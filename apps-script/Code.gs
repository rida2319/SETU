/* ============================================================================
   SETU | ಸೇತು — Backend API
   Google Apps Script web app with a Google Sheet as the database.

   Architecture
     Browser (index.html + js/api.js)
        │  POST text/plain JSON  {action, token?, ...}
        ▼
     doPost / doGet  →  router  →  validation  →  Sheet tables
                                    │
                                    ├── CacheService : OTP state, sessions, rate limits, catalogue cache
                                    ├── LockService  : serialises every write
                                    ├── MailApp      : real email OTP
                                    └── Script Properties : SHEET_ID, PEPPER (never in the repo)

   First run: open the SETU Backend sheet → Extensions → Apps Script → paste
   this file → run setup() once → Deploy as a web app. See apps-script/README.md.
   ========================================================================== */

const VERSION = '1.0.0';

const CFG = {
  OTP_LENGTH: 6,
  OTP_TTL_S: 300,               // a code lives 5 minutes
  OTP_MAX_ATTEMPTS: 5,          // wrong tries before the code is destroyed
  OTP_COOLDOWN_S: 30,           // wait between sends to one recipient
  OTP_MAX_SENDS_PER_HOUR: 5,    // per recipient
  VERIFIED_TTL_S: 1800,         // a verified email must finish registration within 30 min
  SESSION_TTL_H: 24,
  SESSION_CACHE_S: 600,
  CATALOG_CACHE_S: 300,
  LOG_RETENTION_DAYS: 30,
  // global requests per minute, per action (Apps Script cannot see client IPs)
  GLOBAL_LIMITS: {
    'otp.send': 30, 'otp.verify': 60, 'profile.create': 30, 'profile.me': 120,
    'jobs.post': 20, 'applications.create': 30, 'budget.save': 60, 'budget.get': 120, 'logout': 60
  }
};

/* ---------------------------------------------------------------------------
   Schema: one entry per tab, header order = column order.
   setup() creates missing tabs and appends missing columns, so it is safe to
   run again after a schema change.
   ------------------------------------------------------------------------- */
const SCHEMA = {
  Users: ['user_id', 'created_at', 'updated_at', 'first_name', 'last_name', 'dob', 'email', 'email_verified',
          'phone', 'phone_verified', 'gender', 'gender_other', 'pin', 'district', 'state', 'documents',
          'consent_at', 'lang', 'status'],
  Sessions: ['token_hash', 'user_id', 'created_at', 'expires_at', 'revoked_at'],
  OTP_Log: ['timestamp', 'channel', 'recipient_hash', 'event'],
  Scholarships: ['id', 'title_en', 'title_kn', 'audience_en', 'audience_kn', 'summary_en', 'summary_kn',
                 'url', 'steps_en', 'steps_kn', 'documents', 'active'],
  Schemes: ['id', 'title_en', 'title_kn', 'audience_en', 'audience_kn', 'summary_en', 'summary_kn',
            'url', 'steps_en', 'steps_kn', 'documents', 'active'],
  Jobs: ['id', 'type', 'district', 'count', 'pay_per_day', 'title_en', 'title_kn', 'employer_en', 'employer_kn',
         'conditions_en', 'conditions_kn', 'contact_email', 'status', 'verified', 'posted_by', 'created_at'],
  Applications: ['application_id', 'job_id', 'user_id', 'group_size', 'note', 'status', 'created_at'],
  Budgets: ['user_id', 'income', 'food', 'power', 'other', 'schemes', 'food_savings', 'power_savings',
            'cash', 'updated_at'],
  Organisations: ['id', 'kind', 'district', 'name_en', 'name_kn', 'service_en', 'service_kn',
                  'contact_email', 'hours_en', 'hours_kn', 'verified', 'status'],
  Rights: ['article', 'part', 'heading_en', 'heading_kn', 'body_en', 'body_kn', 'source_url'],
  Districts: ['id', 'name_en', 'name_kn'],
  Documents: ['id', 'name_en', 'name_kn', 'ownable']
};

// tabs that hold personal data: never seeded, never cached as a whole
const PRIVATE_TABS = ['Users', 'Sessions', 'OTP_Log', 'Applications', 'Budgets'];

const JOB_STATUSES = ['demo', 'open', 'pending_review', 'closed', 'rejected'];
const ORG_STATUSES = ['sample', 'active', 'hidden'];
const GENDERS = ['male', 'female', 'other'];

/* =============================================================================
   HTTP entry points and router
   ========================================================================== */

const ROUTES = {
  'health': health_,
  'catalog': catalog_,
  'scholarships': (b) => ({ ok: true, items: catalog_().scholarships }),
  'schemes': (b) => ({ ok: true, items: catalog_().schemes }),
  'jobs': jobsList_,
  'orgs': orgsList_,
  'otp.send': otpSend_,
  'otp.verify': otpVerify_,
  'profile.create': profileCreate_,
  'profile.me': profileMe_,
  'logout': logout_,
  'jobs.post': jobsPost_,
  'applications.create': applicationsCreate_,
  'applications.me': applicationsMe_,
  'budget.get': budgetGet_,
  'budget.save': budgetSave_
};

// read-only actions that may also be called with GET ?action=...
const PUBLIC_GET = ['health', 'catalog', 'scholarships', 'schemes', 'jobs', 'orgs'];

function doGet(e) {
  const params = (e && e.parameter) || {};
  const action = String(params.action || 'health');
  if (PUBLIC_GET.indexOf(action) < 0) return json_({ ok: false, reason: 'use_post' });
  return handle_(action, params);
}

function doPost(e) {
  let body;
  try {
    body = JSON.parse((e && e.postData && e.postData.contents) || '{}');
  } catch (err) {
    return json_({ ok: false, reason: 'bad_json' });
  }
  if (!body || typeof body !== 'object' || Array.isArray(body)) return json_({ ok: false, reason: 'bad_json' });
  return handle_(String(body.action || ''), body);
}

function handle_(action, body) {
  if (!Object.prototype.hasOwnProperty.call(ROUTES, action)) return json_({ ok: false, reason: 'unknown_action' });
  const limit = CFG.GLOBAL_LIMITS[action];
  if (limit && !rateLimit_('global:' + action, limit, 60)) return json_({ ok: false, reason: 'rate_limited' });
  try {
    return json_(ROUTES[action](body));
  } catch (err) {
    if (err && err.code) return json_({ ok: false, reason: err.code, field: err.field || undefined });
    // log the failure without request data so no personal details reach the logs
    console.error('SETU action failed: ' + action + ' :: ' + (err && err.message));
    return json_({ ok: false, reason: 'server_error' });
  }
}

function json_(obj) {
  return ContentService.createTextOutput(JSON.stringify(obj)).setMimeType(ContentService.MimeType.JSON);
}

/* =============================================================================
   Public, read-only endpoints
   ========================================================================== */

function health_() {
  return { ok: true, service: 'setu-backend', version: VERSION, time: new Date().toISOString() };
}

function catalog_() {
  const cache = CacheService.getScriptCache();
  const hit = cache.get('catalog:v1');
  if (hit) return JSON.parse(hit);

  const out = {
    ok: true,
    version: VERSION,
    scholarships: entries_('Scholarships'),
    schemes: entries_('Schemes'),
    jobs: readTable_('Jobs').filter((r) => r.status === 'demo' || r.status === 'open').map(publicJob_),
    orgs: readTable_('Organisations').filter((r) => r.status !== 'hidden').map((r) => ({
      id: str_(r.id), kind: str_(r.kind), district: str_(r.district),
      name: loc_(r, 'name'), service: loc_(r, 'service'), hours: loc_(r, 'hours'),
      contact: str_(r.contact_email), verified: r.verified === true, status: str_(r.status)
    })),
    rights: readTable_('Rights').map((r) => ({
      article: str_(r.article), fundamental: str_(r.part) === 'III',
      heading: loc_(r, 'heading'), body: loc_(r, 'body'), source: str_(r.source_url)
    })),
    districts: readTable_('Districts').reduce((acc, r) => { acc[str_(r.id)] = loc_(r, 'name'); return acc; }, {}),
    documents: readTable_('Documents').map((r) => ({ id: str_(r.id), name: loc_(r, 'name'), ownable: r.ownable === true }))
  };
  try { cache.put('catalog:v1', JSON.stringify(out), CFG.CATALOG_CACHE_S); } catch (e) { /* value too large: serve uncached */ }
  return out;
}

function entries_(tab) {
  return readTable_(tab).filter((r) => r.active === true).map((r) => ({
    id: str_(r.id), title: loc_(r, 'title'), audience: loc_(r, 'audience'), summary: loc_(r, 'summary'),
    url: str_(r.url), steps: loc_(r, 'steps'),
    documents: str_(r.documents).split(',').map((s) => s.trim()).filter(Boolean)
  }));
}

function publicJob_(r) {
  return {
    id: str_(r.id), type: str_(r.type), district: str_(r.district),
    count: Number(r.count) || 0, pay: Number(r.pay_per_day) || 0,
    title: loc_(r, 'title'), employer: loc_(r, 'employer'), conditions: loc_(r, 'conditions'),
    contact: str_(r.contact_email), status: str_(r.status), verified: r.verified === true
  };
}

function jobsList_(b) {
  const type = str_(b.type), district = str_(b.district);
  const items = catalog_().jobs.filter((j) => (!type || j.type === type) && (!district || j.district === district));
  return { ok: true, items: items };
}

function orgsList_(b) {
  const kind = str_(b.kind), district = str_(b.district);
  const items = catalog_().orgs.filter((o) => (!kind || o.kind === kind) && (!district || o.district === district));
  return { ok: true, items: items };
}

/* =============================================================================
   OTP: generated, stored (hashed) and checked on the server only.
   The code is never returned to the browser.
   ========================================================================== */

function otpSend_(b) {
  const channel = b.channel === 'phone' ? 'phone' : 'email';
  const to = recipient_(channel, b.to);
  if (channel === 'phone' && !smsConfigured_()) return { ok: false, reason: 'channel_not_configured' };

  const rh = h_(channel + ':' + to);
  const cache = CacheService.getScriptCache();
  if (cache.get('cooldown:' + rh)) return { ok: false, reason: 'cooldown', waitSeconds: CFG.OTP_COOLDOWN_S };
  if (!rateLimit_('send:' + rh, CFG.OTP_MAX_SENDS_PER_HOUR, 3600)) {
    logOtp_(channel, rh, 'send_blocked');
    return { ok: false, reason: 'too_many_requests' };
  }
  if (channel === 'email' && MailApp.getRemainingDailyQuota() < 1) return { ok: false, reason: 'quota_exhausted' };

  const code = randomDigits_(CFG.OTP_LENGTH);
  const record = { h: h_('code:' + rh + ':' + code), a: 0, e: Date.now() + CFG.OTP_TTL_S * 1000 };
  cache.put('otp:' + rh, JSON.stringify(record), CFG.OTP_TTL_S);
  cache.put('cooldown:' + rh, '1', CFG.OTP_COOLDOWN_S);

  try {
    if (channel === 'email') {
      MailApp.sendEmail({
        to: to,
        name: 'SETU',
        subject: 'Your SETU verification code',
        body: 'Your SETU verification code is ' + code + '. It expires in 5 minutes. ' +
              'SETU will never ask you to share this code with anyone.',
        htmlBody: emailHtml_(code)
      });
    } else {
      sendSms_(to, code);
    }
  } catch (err) {
    cache.remove('otp:' + rh);
    cache.remove('cooldown:' + rh);
    logOtp_(channel, rh, 'send_failed');
    return { ok: false, reason: 'send_failed' };
  }
  logOtp_(channel, rh, 'sent');
  return { ok: true, channel: channel, expiresInSeconds: CFG.OTP_TTL_S, cooldownSeconds: CFG.OTP_COOLDOWN_S };
}

function otpVerify_(b) {
  const channel = b.channel === 'phone' ? 'phone' : 'email';
  const to = recipient_(channel, b.to);
  const code = normaliseDigits_(b.code);
  if (!new RegExp('^\\d{' + CFG.OTP_LENGTH + '}$').test(code)) fail_('invalid_code', 'code');

  const rh = h_(channel + ':' + to);
  return withLock_(() => {
    const cache = CacheService.getScriptCache();
    const raw = cache.get('otp:' + rh);
    if (!raw) {
      logOtp_(channel, rh, 'expired');
      return { ok: false, reason: 'expired' };
    }
    const rec = JSON.parse(raw);
    if (rec.h === h_('code:' + rh + ':' + code)) {
      cache.remove('otp:' + rh);
      cache.put('verified:' + rh, '1', CFG.VERIFIED_TTL_S);
      logOtp_(channel, rh, 'verified');
      return { ok: true };
    }
    rec.a += 1;
    if (rec.a >= CFG.OTP_MAX_ATTEMPTS) {
      cache.remove('otp:' + rh);
      logOtp_(channel, rh, 'locked');
      return { ok: false, reason: 'locked' };
    }
    const ttl = Math.max(1, Math.ceil((rec.e - Date.now()) / 1000));
    cache.put('otp:' + rh, JSON.stringify(rec), ttl);
    logOtp_(channel, rh, 'mismatch');
    return { ok: false, reason: 'mismatch', attemptsLeft: CFG.OTP_MAX_ATTEMPTS - rec.a };
  });
}

/* Real SMS needs a paid provider (MSG91, Fast2SMS, Twilio ...). To enable it:
   1. store the provider key as a Script Property (never in code),
   2. implement sendSms_ with UrlFetchApp for that provider,
   3. make smsConfigured_ return true.
   Until then the phone step is a clearly labelled demo in the frontend. */
function smsConfigured_() {
  return false;
}
function sendSms_(phone, code) {
  throw new Error('SMS provider not configured');
}

function emailHtml_(code) {
  return '<div style="font-family:Georgia,serif;max-width:460px;margin:auto;background:#FFF5E1;' +
    'border:1px solid #DCC8A3;border-radius:14px;padding:32px;color:#3B0A12">' +
    '<div style="font-size:13px;letter-spacing:3px;color:#800020;text-transform:uppercase">SETU · ಸೇತು</div>' +
    '<h2 style="margin:8px 0 4px;color:#3B0A12;font-weight:normal">A bridge to a <em style="color:#800020">better tomorrow.</em></h2>' +
    '<p style="color:#5E0F1A;margin:0 0 20px">Your verification code is</p>' +
    '<div style="font-size:38px;font-weight:bold;letter-spacing:10px;color:#800020;background:#F7ECD4;' +
    'border:1px solid #DCC8A3;border-radius:10px;padding:16px;text-align:center">' + code + '</div>' +
    '<p style="color:#5E0F1A;font-size:13px;margin-top:20px">This code expires in 5 minutes. ' +
    'SETU will never ask you to share this code. If you did not request it, you can ignore this email.</p>' +
    '<p style="color:#9B1D30;font-size:12px;margin-top:16px">Hackathon demo · Karnataka</p></div>';
}

/* =============================================================================
   Profiles and sessions
   ========================================================================== */

function profileCreate_(b) {
  if (b.consent !== true) fail_('consent_required', 'consent');
  const p = validateProfile_(b.profile || {});
  const cache = CacheService.getScriptCache();
  const emailKey = 'verified:' + h_('email:' + p.email);
  const phoneKey = 'verified:' + h_('phone:' + p.phone);
  if (!cache.get(emailKey)) fail_('email_not_verified', 'email');
  const phoneVerified = !!cache.get(phoneKey);

  return withLock_(() => {
    const now = new Date();
    const record = {
      updated_at: now, first_name: p.first, last_name: p.last, dob: p.birth, email: p.email,
      email_verified: true, phone: p.phone, phone_verified: phoneVerified, gender: p.gender,
      gender_other: p.genderOther, pin: p.pin, district: p.district, state: p.state,
      documents: p.documents.join(','), consent_at: now, lang: p.lang, status: 'active'
    };
    // the email owner (proved by OTP) may update their own record; one account per email
    const existing = readTable_('Users').filter((u) => str_(u.email).toLowerCase() === p.email)[0];
    let userId;
    if (existing) {
      userId = str_(existing.user_id);
      updateRow_('Users', existing._row, Object.assign({}, existing, record));
    } else {
      userId = 'u_' + Utilities.getUuid().replace(/-/g, '');
      appendRow_('Users', Object.assign({ user_id: userId, created_at: now }, record));
    }
    cache.remove(emailKey);
    cache.remove(phoneKey);

    const token = newToken_();
    const expires = new Date(now.getTime() + CFG.SESSION_TTL_H * 3600 * 1000);
    appendRow_('Sessions', { token_hash: h_('token:' + token), user_id: userId, created_at: now, expires_at: expires, revoked_at: '' });
    const user = Object.assign({ user_id: userId }, record);
    return { ok: true, token: token, expiresAt: expires.toISOString(), profile: publicProfile_(user) };
  });
}

function profileMe_(b) {
  const user = requireUser_(b);
  return { ok: true, profile: publicProfile_(user) };
}

function logout_(b) {
  const token = str_(b.token);
  if (!/^[a-f0-9]{64}$/.test(token)) return { ok: true };
  const th = h_('token:' + token);
  CacheService.getScriptCache().remove('session:' + th);
  return withLock_(() => {
    const s = readTable_('Sessions').filter((r) => r.token_hash === th)[0];
    if (s && !s.revoked_at) updateRow_('Sessions', s._row, Object.assign({}, s, { revoked_at: new Date() }));
    return { ok: true };
  });
}

function requireUser_(b) {
  const token = str_(b.token);
  if (!/^[a-f0-9]{64}$/.test(token)) fail_('unauthorized');
  const th = h_('token:' + token);
  const cache = CacheService.getScriptCache();
  let userId = cache.get('session:' + th);
  if (!userId) {
    const s = readTable_('Sessions').filter((r) => r.token_hash === th)[0];
    if (!s || s.revoked_at || !(s.expires_at instanceof Date) || s.expires_at.getTime() <= Date.now()) fail_('unauthorized');
    userId = str_(s.user_id);
    const ttl = Math.min(CFG.SESSION_CACHE_S, Math.floor((s.expires_at.getTime() - Date.now()) / 1000));
    if (ttl > 0) cache.put('session:' + th, userId, ttl);
  }
  const user = readTable_('Users').filter((u) => str_(u.user_id) === userId)[0];
  if (!user || user.status !== 'active') fail_('unauthorized');
  return user;
}

function publicProfile_(u) {
  return {
    first: str_(u.first_name), last: str_(u.last_name), birth: str_(u.dob), email: str_(u.email),
    phone: str_(u.phone), gender: str_(u.gender), genderOther: str_(u.gender_other), pin: str_(u.pin),
    district: str_(u.district), state: str_(u.state),
    documents: str_(u.documents).split(',').filter(Boolean),
    emailVerified: u.email_verified === true, phoneVerified: u.phone_verified === true
  };
}

function validateProfile_(p) {
  const name = (v, field) => {
    const s = str_(v);
    if (!s || s.length > 60 || /[\d<>@{}\[\]=;:\\/|]/.test(s)) fail_('invalid_field', field);
    return s;
  };
  const text = (v, field, max) => {
    const s = str_(v);
    if (!s || s.length > max || /[<>{}\[\]=\\|]/.test(s)) fail_('invalid_field', field);
    return s;
  };
  const out = {};
  out.first = name(p.first, 'first');
  out.last = name(p.last, 'last');

  out.birth = str_(p.birth);
  const m = /^(\d{2})\/(\d{2})\/(\d{4})$/.exec(out.birth);
  if (!m) fail_('invalid_field', 'birth');
  const day = +m[1], month = +m[2], year = +m[3];
  const date = new Date(year, month - 1, day);
  if (year < 1900 || date > new Date() || date.getFullYear() !== year || date.getMonth() !== month - 1 || date.getDate() !== day) {
    fail_('invalid_field', 'birth');
  }

  out.email = recipient_('email', p.email);
  out.phone = recipient_('phone', p.phone);

  out.gender = str_(p.gender);
  if (GENDERS.indexOf(out.gender) < 0) fail_('invalid_field', 'gender');
  out.genderOther = out.gender === 'other' ? text(p.genderOther, 'genderOther', 60) : '';

  out.pin = str_(p.pin);
  if (!/^[1-9]\d{5}$/.test(out.pin)) fail_('invalid_field', 'pin');
  out.district = text(p.district, 'district', 60);
  out.state = text(p.state, 'state', 60);

  const ownable = ownableDocuments_();
  const docs = Array.isArray(p.documents) ? p.documents.map(str_) : [];
  if (docs.length > ownable.length || docs.some((d) => ownable.indexOf(d) < 0)) fail_('invalid_field', 'documents');
  out.documents = docs.filter((d, i) => docs.indexOf(d) === i);

  out.lang = p.lang === 'kn' ? 'kn' : 'en';
  return out;
}

function ownableDocuments_() {
  const ids = readTable_('Documents').filter((r) => r.ownable === true).map((r) => str_(r.id));
  return ids.length ? ids : ['income', 'caste', 'aadhaar', 'pan', 'bpl', 'ration', 'domicile', 'nri', 'udid'];
}

/* =============================================================================
   Jobs and applications
   ========================================================================== */

function jobsPost_(b) {
  const user = requireUser_(b);
  const j = b.job || {};
  const districts = Object.keys(catalog_().districts);
  const type = str_(j.type);
  if (['individual', 'group'].indexOf(type) < 0) fail_('invalid_field', 'type');
  const district = str_(j.district);
  if (districts.indexOf(district) < 0) fail_('invalid_field', 'district');
  const count = int_(j.count, 1, 500, 'count');
  if (type === 'individual' && count !== 1) fail_('invalid_field', 'count');
  const pay = int_(j.pay, 1, 100000, 'pay');
  const title = plain_(j.title, 'title', 80);
  const employer = plain_(j.employer, 'employer', 80);
  const conditions = plain_(j.conditions, 'conditions', 500);
  const contact = recipient_('email', j.contact);

  return withLock_(() => {
    const id = 'j_' + Utilities.getUuid().replace(/-/g, '').slice(0, 12);
    appendRow_('Jobs', {
      id: id, type: type, district: district, count: count, pay_per_day: pay,
      title_en: title, title_kn: plain_(j.titleKn || title, 'titleKn', 80),
      employer_en: employer, employer_kn: plain_(j.employerKn || employer, 'employerKn', 80),
      conditions_en: conditions, conditions_kn: plain_(j.conditionsKn || conditions, 'conditionsKn', 500),
      contact_email: contact, status: 'pending_review', verified: false,
      posted_by: str_(user.user_id), created_at: new Date()
    });
    // listings stay hidden until a reviewer sets status to "open" in the sheet
    return { ok: true, id: id, status: 'pending_review' };
  });
}

function applicationsCreate_(b) {
  const user = requireUser_(b);
  const jobId = str_(b.jobId);
  const job = readTable_('Jobs').filter((r) => str_(r.id) === jobId)[0];
  if (!job || (job.status !== 'open' && job.status !== 'demo')) fail_('job_unavailable', 'jobId');
  const groupSize = int_(b.groupSize == null ? 1 : b.groupSize, 1, 100, 'groupSize');
  if (job.type === 'individual' && groupSize !== 1) fail_('invalid_field', 'groupSize');
  const note = b.note ? plain_(b.note, 'note', 300) : '';
  const userId = str_(user.user_id);

  return withLock_(() => {
    const dup = readTable_('Applications').some((a) => str_(a.user_id) === userId && str_(a.job_id) === jobId && a.status !== 'withdrawn');
    if (dup) fail_('already_applied', 'jobId');
    const id = 'a_' + Utilities.getUuid().replace(/-/g, '').slice(0, 12);
    appendRow_('Applications', {
      application_id: id, job_id: jobId, user_id: userId, group_size: groupSize,
      note: note, status: 'submitted', created_at: new Date()
    });
    return { ok: true, id: id, status: 'submitted', demoListing: job.status === 'demo' };
  });
}

function applicationsMe_(b) {
  const user = requireUser_(b);
  const userId = str_(user.user_id);
  const jobs = readTable_('Jobs').reduce((acc, j) => { acc[str_(j.id)] = j; return acc; }, {});
  const items = readTable_('Applications').filter((a) => str_(a.user_id) === userId).map((a) => ({
    id: str_(a.application_id), jobId: str_(a.job_id),
    jobTitle: jobs[str_(a.job_id)] ? loc_(jobs[str_(a.job_id)], 'title') : null,
    groupSize: Number(a.group_size) || 1, status: str_(a.status),
    createdAt: a.created_at instanceof Date ? a.created_at.toISOString() : str_(a.created_at)
  }));
  return { ok: true, items: items };
}

/* =============================================================================
   Budget
   ========================================================================== */

function budgetGet_(b) {
  const user = requireUser_(b);
  const row = readTable_('Budgets').filter((r) => str_(r.user_id) === str_(user.user_id))[0];
  if (!row) return { ok: true, budget: null };
  return {
    ok: true,
    budget: {
      income: Number(row.income) || 0, food: Number(row.food) || 0, power: Number(row.power) || 0,
      other: Number(row.other) || 0, schemes: str_(row.schemes).split(',').filter(Boolean),
      foodSavings: Number(row.food_savings) || 0, powerSavings: Number(row.power_savings) || 0,
      cash: Number(row.cash) || 0
    }
  };
}

function budgetSave_(b) {
  const user = requireUser_(b);
  const x = b.budget || {};
  const max = 99999999;
  const schemeIds = catalog_().schemes.map((s) => s.id);
  const schemes = Array.isArray(x.schemes) ? x.schemes.map(str_) : [];
  if (schemes.some((s) => schemeIds.indexOf(s) < 0)) fail_('invalid_field', 'schemes');
  const record = {
    user_id: str_(user.user_id),
    income: int_(x.income, 0, max, 'income'), food: int_(x.food, 0, max, 'food'),
    power: int_(x.power, 0, max, 'power'), other: int_(x.other, 0, max, 'other'),
    schemes: schemes.filter((s, i) => schemes.indexOf(s) === i).join(','),
    food_savings: int_(x.foodSavings || 0, 0, max, 'foodSavings'),
    power_savings: int_(x.powerSavings || 0, 0, max, 'powerSavings'),
    cash: int_(x.cash || 0, 0, max, 'cash'),
    updated_at: new Date()
  };
  return withLock_(() => {
    const row = readTable_('Budgets').filter((r) => str_(r.user_id) === record.user_id)[0];
    if (row) updateRow_('Budgets', row._row, record);
    else appendRow_('Budgets', record);
    return { ok: true, savedAt: record.updated_at.toISOString() };
  });
}

/* =============================================================================
   Sheet access layer
   ========================================================================== */

function ss_() {
  const id = PropertiesService.getScriptProperties().getProperty('SHEET_ID');
  return id ? SpreadsheetApp.openById(id) : SpreadsheetApp.getActiveSpreadsheet();
}

function sheet_(name) {
  const sh = ss_().getSheetByName(name);
  if (!sh) throw new Error('Missing tab ' + name + '. Run setup().');
  return sh;
}

// Rows as objects keyed by header. _row is the 1-based sheet row for updates.
function readTable_(name) {
  const values = sheet_(name).getDataRange().getValues();
  if (values.length < 2) return [];
  const head = values[0].map(String);
  return values.slice(1)
    .map((r, i) => {
      const o = { _row: i + 2 };
      head.forEach((h, j) => { o[h] = r[j]; });
      return o;
    })
    // a row counts only if its key (first column) is filled; checkboxes alone don't make a row
    .filter((o) => str_(o[head[0]]) !== '');
}

function appendRow_(name, obj) {
  const sh = sheet_(name);
  const head = sh.getRange(1, 1, 1, sh.getLastColumn()).getValues()[0].map(String);
  sh.appendRow(head.map((h) => cell_(obj[h])));
}

function updateRow_(name, row, obj) {
  const sh = sheet_(name);
  const head = sh.getRange(1, 1, 1, sh.getLastColumn()).getValues()[0].map(String);
  sh.getRange(row, 1, 1, head.length).setValues([head.map((h) => cell_(obj[h]))]);
}

/* Formula-injection guard and type preservation.
   Text that starts with = + - @ or a digit is stored with a leading apostrophe,
   so Sheets keeps it as literal text (no formulas, no date/number guessing). */
function cell_(v) {
  if (v === undefined || v === null) return '';
  if (v instanceof Date || typeof v === 'number' || typeof v === 'boolean') return v;
  const s = String(v).replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g, '').slice(0, 2000);
  return /^[=+\-@\t\r\d]/.test(s) ? "'" + s : s;
}

function withLock_(fn) {
  const lock = LockService.getScriptLock();
  if (!lock.tryLock(15000)) fail_('busy');
  try {
    return fn();
  } finally {
    lock.releaseLock();
  }
}

/* =============================================================================
   Helpers: validation, hashing, rate limits, logging
   ========================================================================== */

function fail_(code, field) {
  const e = new Error(code);
  e.code = code;
  e.field = field;
  throw e;
}

function str_(v) {
  return v === undefined || v === null ? '' : String(v).trim();
}

function loc_(row, base) {
  const en = str_(row[base + '_en']);
  return { en: en, kn: str_(row[base + '_kn']) || en };
}

function int_(v, min, max, field) {
  const n = Number(v);
  if (!Number.isInteger(n) || n < min || n > max) fail_('invalid_field', field);
  return n;
}

function plain_(v, field, max) {
  const s = str_(v);
  if (!s || s.length > max || /[<>{}\\]/.test(s)) fail_('invalid_field', field);
  return s;
}

// accepts ASCII, Kannada (೦-೯) and Devanagari digits, drops spaces
function normaliseDigits_(v) {
  return str_(v).replace(/\s+/g, '').replace(/[\u0CE6-\u0CEF\u0966-\u096F]/g, (c) => {
    const code = c.charCodeAt(0);
    return String(code >= 0x0CE6 && code <= 0x0CEF ? code - 0x0CE6 : code - 0x0966);
  });
}

function recipient_(channel, v) {
  if (channel === 'email') {
    const s = str_(v).toLowerCase();
    if (s.length > 254 || !/^[^\s@<>()[\],;:"]{1,64}@[^\s@<>()[\],;:"]+\.[a-z]{2,}$/.test(s)) fail_('invalid_field', 'email');
    return s;
  }
  let d = normaliseDigits_(v).replace(/^\+?91/, '').replace(/^0/, '');
  if (!/^[6-9]\d{9}$/.test(d)) fail_('invalid_field', 'phone');
  return d;
}

function sha256_(s) {
  const bytes = Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, s, Utilities.Charset.UTF_8);
  return bytes.map((b) => ('0' + (b & 0xff).toString(16)).slice(-2)).join('');
}

function pepper_() {
  const props = PropertiesService.getScriptProperties();
  let p = props.getProperty('PEPPER');
  if (!p) {
    p = Utilities.getUuid() + Utilities.getUuid();
    props.setProperty('PEPPER', p);
  }
  return p;
}

// keyed hash: lookups and logs never hold raw codes, tokens or recipients
function h_(s) {
  return sha256_(pepper_() + '|' + s);
}

function newToken_() {
  return (Utilities.getUuid() + Utilities.getUuid()).replace(/-/g, '');
}

// unbiased random digits from UUID v4 randomness (rejection sampling)
function randomDigits_(n) {
  const max = Math.pow(10, n);
  const limit = Math.floor(0x100000000 / max) * max;
  for (;;) {
    const x = parseInt(Utilities.getUuid().replace(/-/g, '').slice(0, 8), 16);
    if (x < limit) return String(x % max).padStart(n, '0');
  }
}

function rateLimit_(key, limit, windowS) {
  const cache = CacheService.getScriptCache();
  const k = 'rl:' + key + ':' + Math.floor(Date.now() / (windowS * 1000));
  const n = Number(cache.get(k) || 0) + 1;
  cache.put(k, String(n), windowS + 5);
  return n <= limit;
}

// appendRow is safe for concurrent appends, and this may run inside withLock_ already,
// so it takes no lock of its own
function logOtp_(channel, recipientHash, event) {
  try {
    appendRow_('OTP_Log', {
      timestamp: new Date(), channel: channel, recipient_hash: recipientHash.slice(0, 16), event: event
    });
  } catch (e) { /* logging must never break the request */ }
}

/* =============================================================================
   Admin: setup, maintenance and self-test (run from the Apps Script editor)
   ========================================================================== */

function setup() {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  if (!ss) throw new Error('Open this script from the SETU Backend sheet (Extensions → Apps Script), then run setup() again.');
  const props = PropertiesService.getScriptProperties();
  props.setProperty('SHEET_ID', ss.getId());
  pepper_();

  const first = ss.getSheetByName('Sheet1');
  if (first && !ss.getSheetByName('README')) first.setName('README');
  if (!ss.getSheetByName('README')) ss.insertSheet('README', 0);

  Object.keys(SCHEMA).forEach((name) => ensureTab_(ss, name, SCHEMA[name]));
  Object.keys(SEED).forEach((name) => seedIfEmpty_(ss, name, SEED[name]));
  addValidation_(ss);
  writeReadme_(ss.getSheetByName('README'));

  ScriptApp.getProjectTriggers()
    .filter((t) => t.getHandlerFunction() === 'cleanup')
    .forEach((t) => ScriptApp.deleteTrigger(t));
  ScriptApp.newTrigger('cleanup').timeBased().everyDays(1).atHour(3).create();

  clearCache();
  Logger.log('SETU setup complete: ' + Object.keys(SCHEMA).length + ' tabs ready.');
}

function ensureTab_(ss, name, headers) {
  const sh = ss.getSheetByName(name) || ss.insertSheet(name);
  const lastCol = Math.max(sh.getLastColumn(), 1);
  const current = sh.getRange(1, 1, 1, lastCol).getValues()[0].map(String).filter(Boolean);
  const missing = headers.filter((h) => current.indexOf(h) < 0);
  if (!current.length) {
    sh.getRange(1, 1, 1, headers.length).setValues([headers]);
  } else if (missing.length) {
    sh.getRange(1, current.length + 1, 1, missing.length).setValues([missing]);
  }
  const width = Math.max(current.length + (current.length ? missing.length : headers.length), headers.length);
  sh.getRange(1, 1, 1, width)
    .setFontWeight('bold').setBackground('#800020').setFontColor('#FFF5E1').setFontFamily('Arial');
  sh.setFrozenRows(1);
  sh.setTabColor(PRIVATE_TABS.indexOf(name) >= 0 ? '#3B0A12' : '#B0303C');
  // dates and timestamps readable in the sheet
  headers.forEach((h, i) => {
    if (/_at$|^timestamp$/.test(h)) sh.getRange(2, i + 1, Math.max(sh.getMaxRows() - 1, 1), 1).setNumberFormat('yyyy-mm-dd hh:mm');
  });
}

function seedIfEmpty_(ss, name, rows) {
  const sh = ss.getSheetByName(name);
  if (sh.getLastRow() > 1 || !rows.length) return;
  const head = sh.getRange(1, 1, 1, sh.getLastColumn()).getValues()[0].map(String);
  const values = rows.map((r) => head.map((h) => cell_(r[h])));
  sh.getRange(2, 1, values.length, head.length).setValues(values);
  sh.getRange(1, 1, values.length + 1, head.length).setWrap(true).setVerticalAlignment('top');
  sh.setColumnWidths(1, head.length, 180);
}

// Dropdowns cover the whole column (validation alone adds no content).
// Checkboxes go only on rows that already hold data: checkbox cells count as
// content, and pre-filling them would push appendRow() far down the sheet.
function addValidation_(ss) {
  const list = (values) => SpreadsheetApp.newDataValidation().requireValueInList(values, true).setAllowInvalid(false).build();
  const col = (sh, header) => SCHEMA[sh.getName()].indexOf(header) + 1;
  const dataRows = (sh) => Math.max(sh.getLastRow() - 1, 1);
  const jobs = ss.getSheetByName('Jobs');
  jobs.getRange(2, col(jobs, 'status'), 999, 1).setDataValidation(list(JOB_STATUSES));
  jobs.getRange(2, col(jobs, 'verified'), dataRows(jobs), 1).insertCheckboxes();
  const orgs = ss.getSheetByName('Organisations');
  orgs.getRange(2, col(orgs, 'status'), 999, 1).setDataValidation(list(ORG_STATUSES));
  orgs.getRange(2, col(orgs, 'verified'), dataRows(orgs), 1).insertCheckboxes();
  ['Scholarships', 'Schemes'].forEach((n) => {
    const sh = ss.getSheetByName(n);
    sh.getRange(2, col(sh, 'active'), dataRows(sh), 1).insertCheckboxes();
  });
}

function writeReadme_(sh) {
  sh.clear();
  const rows = [
    ['SETU Backend', ''],
    ['What this is', 'Database for the SETU hackathon demo, served by the Apps Script web app bound to this sheet.'],
    ['Use sample details', 'This is a demo. Register with fictional personal details only.'],
    ['', ''],
    ['Tab', 'Purpose'],
    ['Users', 'Registered profiles. Personal data: do not share this sheet.'],
    ['Sessions', 'Sign-in sessions. Only a keyed hash of each token is stored.'],
    ['OTP_Log', 'OTP events (sent, verified, mismatch, locked). No codes and no raw email or phone numbers.'],
    ['Scholarships, Schemes', 'Catalogue shown in the app. Untick "active" to hide an entry.'],
    ['Jobs', 'Listings. Employer posts arrive as pending_review; set status to open to publish. Tick verified only after a real check.'],
    ['Applications', 'Job applications and group interest from signed-in users.'],
    ['Budgets', 'Saved monthly budgets, one row per user.'],
    ['Organisations', 'SHG and NGO directory by district. status: sample, active or hidden.'],
    ['Rights', 'Constitution articles shown on the Rights page. Part III = fundamental rights, Part IV = directive principles.'],
    ['Districts, Documents', 'Reference lists used for validation.'],
    ['', ''],
    ['Editing content', 'Catalogue changes appear in the app within 5 minutes, or at once after running clearCache() in Apps Script.'],
    ['Maintenance', 'cleanup() runs daily: removes expired sessions and OTP log rows older than 30 days.']
  ];
  sh.getRange(1, 1, rows.length, 2).setValues(rows);
  sh.getRange('A1').setFontSize(16).setFontWeight('bold').setFontColor('#800020');
  sh.getRange('A5:B5').setFontWeight('bold').setBackground('#800020').setFontColor('#FFF5E1');
  sh.getRange(1, 1, rows.length, 2).setFontFamily('Arial').setWrap(true).setVerticalAlignment('top');
  sh.setColumnWidth(1, 200);
  sh.setColumnWidth(2, 620);
  sh.setTabColor('#800020');
}

// Daily maintenance (installed by setup)
function cleanup() {
  withLock_(() => {
    const now = Date.now();
    deleteRows_('Sessions', (r) => r.revoked_at || !(r.expires_at instanceof Date) || r.expires_at.getTime() < now);
    const cutoff = now - CFG.LOG_RETENTION_DAYS * 86400000;
    deleteRows_('OTP_Log', (r) => r.timestamp instanceof Date && r.timestamp.getTime() < cutoff);
  });
}

function deleteRows_(name, predicate) {
  const sh = sheet_(name);
  readTable_(name).filter(predicate).map((r) => r._row).sort((a, b) => b - a).forEach((row) => sh.deleteRow(row));
}

function clearCache() {
  CacheService.getScriptCache().remove('catalog:v1');
}

// Simple trigger: catalogue edits made in the sheet show up immediately
function onEdit(e) {
  try { clearCache(); } catch (err) { /* ignore */ }
}

// Run from the editor after setup() to check the database answers correctly
function selfTest() {
  const c = catalog_();
  Logger.log(JSON.stringify(health_()));
  Logger.log('scholarships=%s schemes=%s jobs=%s orgs=%s rights=%s districts=%s documents=%s',
    c.scholarships.length, c.schemes.length, c.jobs.length, c.orgs.length, c.rights.length,
    Object.keys(c.districts).length, c.documents.length);
  Logger.log('Email quota left today: ' + MailApp.getRemainingDailyQuota());
}

/* =============================================================================
   Seed data — mirrors the content built into index.html so both stay in step.
   Only written to empty tabs; edit the sheet afterwards, not this block.
   ========================================================================== */

const AHARA = 'https://www.ahara.karnataka.gov.in/Home/EServices';
const SEVA = 'https://sevasindhu.karnataka.gov.in/';
const CONSTITUTION = 'https://www.legislative.gov.in/static/uploads/2025/07/359f70a69695affb9d72f8393102bd2e.pdf';

const SEED = {
  Districts: [
    { id: 'bengaluru', name_en: 'Bengaluru Urban', name_kn: 'ಬೆಂಗಳೂರು ನಗರ' },
    { id: 'mysuru', name_en: 'Mysuru', name_kn: 'ಮೈಸೂರು' },
    { id: 'dharwad', name_en: 'Dharwad', name_kn: 'ಧಾರವಾಡ' },
    { id: 'belagavi', name_en: 'Belagavi', name_kn: 'ಬೆಳಗಾವಿ' }
  ],

  Documents: [
    { id: 'income', name_en: 'Income certificate', name_kn: 'ಆದಾಯ ಪ್ರಮಾಣಪತ್ರ', ownable: true },
    { id: 'caste', name_en: 'Caste certificate', name_kn: 'ಜಾತಿ ಪ್ರಮಾಣಪತ್ರ', ownable: true },
    { id: 'aadhaar', name_en: 'Aadhaar card', name_kn: 'ಆಧಾರ್ ಕಾರ್ಡ್', ownable: true },
    { id: 'pan', name_en: 'PAN card', name_kn: 'ಪ್ಯಾನ್ ಕಾರ್ಡ್', ownable: true },
    { id: 'bpl', name_en: 'BPL card', name_kn: 'ಬಿಪಿಎಲ್ ಕಾರ್ಡ್', ownable: true },
    { id: 'ration', name_en: 'Ration card', name_kn: 'ಪಡಿತರ ಚೀಟಿ', ownable: true },
    { id: 'domicile', name_en: 'Domicile certificate', name_kn: 'ನಿವಾಸ ಪ್ರಮಾಣಪತ್ರ', ownable: true },
    { id: 'nri', name_en: 'NRI certificate', name_kn: 'ಎನ್‌ಆರ್‌ಐ ಪ್ರಮಾಣಪತ್ರ', ownable: true },
    { id: 'udid', name_en: 'Unique Disability ID', name_kn: 'ವಿಶಿಷ್ಟ ಅಂಗವೈಕಲ್ಯ ಗುರುತಿನ ಚೀಟಿ', ownable: true },
    { id: 'admission', name_en: 'Admission or enrolment proof', name_kn: 'ಪ್ರವೇಶ ಅಥವಾ ನೋಂದಣಿ ಪುರಾವೆ', ownable: false },
    { id: 'marks', name_en: 'Latest marks card', name_kn: 'ಇತ್ತೀಚಿನ ಅಂಕಪಟ್ಟಿ', ownable: false },
    { id: 'bank', name_en: 'Bank account details', name_kn: 'ಬ್ಯಾಂಕ್ ಖಾತೆಯ ವಿವರಗಳು', ownable: false },
    { id: 'passport', name_en: 'Passport and overseas status proof', name_kn: 'ಪಾಸ್‌ಪೋರ್ಟ್ ಮತ್ತು ವಿದೇಶಿ ನಿವಾಸ ಸ್ಥಿತಿಯ ಪುರಾವೆ', ownable: false }
  ],

  Scholarships: [
    {
      id: 'ssp', active: true, url: 'https://ssp.karnataka.gov.in/', documents: 'aadhaar,income,caste,domicile,bank',
      title_en: 'State Scholarship Portal', title_kn: 'ರಾಜ್ಯ ವಿದ್ಯಾರ್ಥಿವೇತನ ಪೋರ್ಟಲ್ (SSP)',
      audience_en: 'Eligible Karnataka students', audience_kn: 'ಅರ್ಹ ಕರ್ನಾಟಕ ವಿದ್ಯಾರ್ಥಿಗಳು',
      summary_en: 'Explore Karnataka’s pre-matric and post-matric scholarship programmes.',
      summary_kn: 'ಕರ್ನಾಟಕದ ಮೆಟ್ರಿಕ್ ಪೂರ್ವ ಮತ್ತು ಮೆಟ್ರಿಕ್ ನಂತರದ ವಿದ್ಯಾರ್ಥಿವೇತನಗಳನ್ನು ನೋಡಿ.',
      steps_en: 'Choose the pre-matric or post-matric portal and confirm the department’s criteria. Create or open your student account, fill in the application and follow the school or college verification instructions.',
      steps_kn: 'ಮೆಟ್ರಿಕ್ ಪೂರ್ವ ಅಥವಾ ನಂತರದ ಪೋರ್ಟಲ್ ಆಯ್ಕೆ ಮಾಡಿ ಇಲಾಖೆಯ ಅರ್ಹತೆ ಪರಿಶೀಲಿಸಿ. ವಿದ್ಯಾರ್ಥಿ ಖಾತೆಗೆ ಪ್ರವೇಶಿಸಿ ಅರ್ಜಿ ಭರ್ತಿ ಮಾಡಿ ಶಾಲೆ ಅಥವಾ ಕಾಲೇಜಿನ ಪರಿಶೀಲನಾ ಸೂಚನೆಗಳನ್ನು ಅನುಸರಿಸಿ.'
    },
    {
      id: 'nsp', active: true, url: 'https://scholarships.gov.in/', documents: 'aadhaar,income,bank',
      title_en: 'National Scholarship Portal', title_kn: 'ರಾಷ್ಟ್ರೀಯ ವಿದ್ಯಾರ್ಥಿವೇತನ ಪೋರ್ಟಲ್ (NSP)',
      audience_en: 'Students who meet the selected scheme rules', audience_kn: 'ಆಯ್ದ ಯೋಜನೆಯ ನಿಯಮಗಳನ್ನು ಪೂರೈಸುವ ವಿದ್ಯಾರ್ಥಿಗಳು',
      summary_en: 'Find central and other participating scholarship programmes in one portal.',
      summary_kn: 'ಕೇಂದ್ರ ಮತ್ತು ಇತರ ಭಾಗವಹಿಸುವ ವಿದ್ಯಾರ್ಥಿವೇತನ ಯೋಜನೆಗಳನ್ನು ಒಂದೇ ಪೋರ್ಟಲ್‌ನಲ್ಲಿ ಹುಡುಕಿ.',
      steps_en: 'Read the scheme guidelines and follow the portal’s One Time Registration instructions. Select the scheme, submit the documents it requests and track verification in your account.',
      steps_kn: 'ಯೋಜನೆಯ ಮಾರ್ಗಸೂಚಿ ಓದಿ ಮತ್ತು ಪೋರ್ಟಲ್‌ನ ಒಂದು ಬಾರಿಯ ನೋಂದಣಿ ಸೂಚನೆ ಅನುಸರಿಸಿ. ಯೋಜನೆ ಆಯ್ಕೆ ಮಾಡಿ, ಕೇಳಿದ ದಾಖಲೆ ಸಲ್ಲಿಸಿ, ಖಾತೆಯಲ್ಲಿ ಪರಿಶೀಲನೆಯ ಸ್ಥಿತಿ ನೋಡಿ.'
    },
    {
      id: 'spdc', active: true, url: 'https://www.mea.gov.in/spdc.htm', documents: 'passport,nri,income,admission',
      title_en: 'Scholarship Programme for Diaspora Children', title_kn: 'ವಿದೇಶದಲ್ಲಿರುವ ಭಾರತೀಯರ ಮಕ್ಕಳ ವಿದ್ಯಾರ್ಥಿವೇತನ (SPDC)',
      audience_en: 'Eligible diaspora students pursuing undergraduate study in India',
      audience_kn: 'ಭಾರತದಲ್ಲಿ ಪದವಿ ಓದುತ್ತಿರುವ ಅರ್ಹ ಅನಿವಾಸಿ ಭಾರತೀಯ ಸಮುದಾಯದ ವಿದ್ಯಾರ್ಥಿಗಳು',
      summary_en: 'Ministry of External Affairs programme that helps eligible students with higher education costs.',
      summary_kn: 'ಅರ್ಹ ವಿದ್ಯಾರ್ಥಿಗಳ ಉನ್ನತ ಶಿಕ್ಷಣ ವೆಚ್ಚಕ್ಕೆ ವಿದೇಶಾಂಗ ಸಚಿವಾಲಯದ ನೆರವು.',
      steps_en: 'Read the current intake guidelines for course, year and overseas category. Gather the required proof and follow the application route named in those guidelines.',
      steps_kn: 'ಪ್ರಸ್ತುತ ಪ್ರವೇಶದ ಕೋರ್ಸ್, ವರ್ಷ ಮತ್ತು ವಿದೇಶಿ ವರ್ಗದ ಮಾರ್ಗಸೂಚಿ ಓದಿ. ಅಗತ್ಯ ಪುರಾವೆ ಸಂಗ್ರಹಿಸಿ ಅದರಲ್ಲಿ ತಿಳಿಸಿದ ವಿಧಾನದಲ್ಲಿ ಅರ್ಜಿ ಸಲ್ಲಿಸಿ.'
    },
    {
      id: 'ksou', active: true, url: 'https://www.ksoumysuru.ac.in/index.php/admissions/', documents: 'admission,marks',
      title_en: 'KSOU fee exemption', title_kn: 'ಕೆಎಸ್‌ಒಯು ಶುಲ್ಕ ವಿನಾಯಿತಿ',
      audience_en: 'Transgender applicants who meet KSOU admission criteria',
      audience_kn: 'ಕೆಎಸ್‌ಒಯು ಪ್ರವೇಶ ನಿಯಮ ಪೂರೈಸುವ ಟ್ರಾನ್ಸ್‌ಜೆಂಡರ್ ಅಭ್ಯರ್ಥಿಗಳು',
      summary_en: 'KSOU’s admission notice lists a full fee exemption for transgender candidates.',
      summary_kn: 'ಕೆಎಸ್‌ಒಯು ಪ್ರವೇಶ ಪ್ರಕಟಣೆಯಲ್ಲಿ ಟ್ರಾನ್ಸ್‌ಜೆಂಡರ್ ಅಭ್ಯರ್ಥಿಗಳಿಗೆ ಪೂರ್ಣ ಶುಲ್ಕ ವಿನಾಯಿತಿ ನೀಡಲಾಗಿದೆ.',
      steps_en: 'Check the latest prospectus, then ask the admission centre or scholarship cell which proof it accepts for the exemption. Apply for the chosen programme through KSOU.',
      steps_kn: 'ಇತ್ತೀಚಿನ ಪ್ರವೇಶ ಕೈಪಿಡಿ ನೋಡಿ. ವಿನಾಯಿತಿಗೆ ಯಾವ ಪುರಾವೆ ಸ್ವೀಕರಿಸುತ್ತಾರೆಂದು ಪ್ರವೇಶ ಕೇಂದ್ರ ಅಥವಾ ವಿದ್ಯಾರ್ಥಿವೇತನ ವಿಭಾಗವನ್ನು ಕೇಳಿ. ಕೆಎಸ್‌ಒಯು ಮೂಲಕ ಕೋರ್ಸ್‌ಗೆ ಅರ್ಜಿ ಸಲ್ಲಿಸಿ.'
    }
  ],

  Schemes: [
    {
      id: 'bpl', active: true, url: AHARA, documents: '',
      title_en: 'BPL ration card', title_kn: 'ಬಿಪಿಎಲ್ ಪಡಿತರ ಚೀಟಿ',
      audience_en: 'Households that qualify under Karnataka’s priority criteria', audience_kn: 'ಕರ್ನಾಟಕದ ಆದ್ಯತಾ ಮಾನದಂಡ ಪೂರೈಸುವ ಕುಟುಂಬಗಳು',
      summary_en: 'Eligible priority households can access subsidised food through the public distribution system.',
      summary_kn: 'ಅರ್ಹ ಆದ್ಯತಾ ಕುಟುಂಬಗಳು ಸಾರ್ವಜನಿಕ ವಿತರಣಾ ವ್ಯವಸ್ಥೆಯ ಮೂಲಕ ಸಬ್ಸಿಡಿ ಆಹಾರ ಪಡೆಯಬಹುದು.',
      steps_en: 'Check Ahara’s current priority-household criteria and application availability. Use the listed application channel or ask a local food department office. Keep the acknowledgement to check status.',
      steps_kn: 'ಆಹಾರ ಪೋರ್ಟಲ್‌ನಲ್ಲಿ ಆದ್ಯತಾ ಕುಟುಂಬದ ಮಾನದಂಡ ಮತ್ತು ಅರ್ಜಿ ಲಭ್ಯತೆ ನೋಡಿ. ಸೂಚಿಸಿದ ಮಾರ್ಗದಲ್ಲಿ ಅರ್ಜಿ ಸಲ್ಲಿಸಿ ಅಥವಾ ಸ್ಥಳೀಯ ಆಹಾರ ಕಚೇರಿಯನ್ನು ಸಂಪರ್ಕಿಸಿ. ಸ್ಥಿತಿ ನೋಡಲು ಸ್ವೀಕೃತಿಯನ್ನು ಉಳಿಸಿ.'
    },
    {
      id: 'ration', active: true, url: AHARA, documents: '',
      title_en: 'Ration card', title_kn: 'ಪಡಿತರ ಚೀಟಿ',
      audience_en: 'Karnataka households applying for a new card or update', audience_kn: 'ಹೊಸ ಚೀಟಿ ಅಥವಾ ತಿದ್ದುಪಡಿಗೆ ಅರ್ಜಿ ಸಲ್ಲಿಸುವ ಕರ್ನಾಟಕದ ಕುಟುಂಬಗಳು',
      summary_en: 'Records the household for food distribution services. Entitlements depend on card category.',
      summary_kn: 'ಆಹಾರ ವಿತರಣಾ ಸೇವೆಗಾಗಿ ಕುಟುಂಬವನ್ನು ದಾಖಲಿಸುತ್ತದೆ. ಸೌಲಭ್ಯಗಳು ಚೀಟಿಯ ವರ್ಗವನ್ನು ಅವಲಂಬಿಸಿವೆ.',
      steps_en: 'Open Ahara e-services and choose the relevant new-card or update service. Follow the prompts for household details and required proof, then save the reference number.',
      steps_kn: 'ಆಹಾರ ಇ-ಸೇವೆಯಲ್ಲಿ ಹೊಸ ಚೀಟಿ ಅಥವಾ ತಿದ್ದುಪಡಿ ಸೇವೆಯನ್ನು ಆಯ್ಕೆ ಮಾಡಿ. ಕುಟುಂಬದ ವಿವರ ಮತ್ತು ಅಗತ್ಯ ಪುರಾವೆ ಸಲ್ಲಿಸಿ ಉಲ್ಲೇಖ ಸಂಖ್ಯೆಯನ್ನು ಉಳಿಸಿ.'
    },
    {
      id: 'jyoti', active: true, url: SEVA, documents: '',
      title_en: 'Gruha Jyothi', title_kn: 'ಗೃಹ ಜ್ಯೋತಿ',
      audience_en: 'Eligible domestic electricity consumers in Karnataka', audience_kn: 'ಕರ್ನಾಟಕದ ಅರ್ಹ ಗೃಹ ವಿದ್ಯುತ್ ಗ್ರಾಹಕರು',
      summary_en: 'Electricity bill relief for qualifying domestic connections.',
      summary_kn: 'ಅರ್ಹ ಗೃಹ ವಿದ್ಯುತ್ ಸಂಪರ್ಕಗಳ ಬಿಲ್‌ಗೆ ಸಹಾಯ.',
      steps_en: 'Find Gruha Jyothi in Seva Sindhu and read the current terms. Keep a recent bill with your account ID handy, follow the portal instructions and retain the acknowledgement.',
      steps_kn: 'ಸೇವಾ ಸಿಂಧುವಿನಲ್ಲಿ ಗೃಹ ಜ್ಯೋತಿ ಹುಡುಕಿ ಪ್ರಸ್ತುತ ನಿಯಮ ಓದಿ. ಖಾತೆ ಐಡಿ ಇರುವ ಇತ್ತೀಚಿನ ಬಿಲ್ ಸಿದ್ಧವಾಗಿಡಿ, ಸೂಚನೆ ಅನುಸರಿಸಿ ಮತ್ತು ಸ್ವೀಕೃತಿ ಉಳಿಸಿ.'
    },
    {
      id: 'lakshmi', active: true, url: SEVA, documents: '',
      title_en: 'Gruha Lakshmi', title_kn: 'ಗೃಹ ಲಕ್ಷ್ಮಿ',
      audience_en: 'Eligible women heads of Karnataka households', audience_kn: 'ಕರ್ನಾಟಕದ ಅರ್ಹ ಮಹಿಳಾ ಕುಟುಂಬ ಮುಖ್ಯಸ್ಥರು',
      summary_en: 'Financial assistance for eligible women who head their households.',
      summary_kn: 'ಅರ್ಹ ಮಹಿಳಾ ಕುಟುಂಬ ಮುಖ್ಯಸ್ಥರಿಗೆ ಆರ್ಥಿಕ ನೆರವು.',
      steps_en: 'Find Gruha Lakshmi in Seva Sindhu or ask an authorised service centre. Verify the current eligibility rules and have your ration card and requested bank or identification details ready.',
      steps_kn: 'ಸೇವಾ ಸಿಂಧುವಿನಲ್ಲಿ ಗೃಹ ಲಕ್ಷ್ಮಿ ಹುಡುಕಿ ಅಥವಾ ಅಧಿಕೃತ ಸೇವಾ ಕೇಂದ್ರವನ್ನು ಕೇಳಿ. ಪ್ರಸ್ತುತ ಅರ್ಹತೆ ಪರಿಶೀಲಿಸಿ ಪಡಿತರ ಚೀಟಿ ಮತ್ತು ಕೇಳಿದ ಬ್ಯಾಂಕ್ ಅಥವಾ ಗುರುತಿನ ವಿವರ ಸಿದ್ಧಪಡಿಸಿ.'
    }
  ],

  Jobs: [
    {
      id: 'site', type: 'group', district: 'bengaluru', count: 8, pay_per_day: 650, status: 'demo', verified: false,
      posted_by: 'seed', contact_email: 'jobs@example.invalid',
      title_en: 'Construction helpers', title_kn: 'ನಿರ್ಮಾಣ ಸಹಾಯಕರು',
      employer_en: 'Demo Site Works', employer_kn: 'ಮಾದರಿ ನಿರ್ಮಾಣ ಸಂಸ್ಥೆ',
      conditions_en: 'Day shift. Carry materials under a supervisor. Gloves and helmets are supplied in this example.',
      conditions_kn: 'ಹಗಲು ಪಾಳಿ. ಮೇಲ್ವಿಚಾರಕರ ಸೂಚನೆಯಂತೆ ಸಾಮಗ್ರಿ ಸಾಗಿಸಿ. ಈ ಉದಾಹರಣೆಯಲ್ಲಿ ಕೈಗವಸು ಮತ್ತು ಹೆಲ್ಮೆಟ್ ನೀಡಲಾಗುತ್ತದೆ.'
    },
    {
      id: 'clean', type: 'individual', district: 'mysuru', count: 1, pay_per_day: 520, status: 'demo', verified: false,
      posted_by: 'seed', contact_email: 'jobs@example.invalid',
      title_en: 'Facilities cleaner', title_kn: 'ಸ್ವಚ್ಛತಾ ಸಿಬ್ಬಂದಿ',
      employer_en: 'Demo Facility Services', employer_kn: 'ಮಾದರಿ ಕಟ್ಟಡ ಸೇವೆ',
      conditions_en: 'Morning shift. Clean common areas with provided supplies. Confirm breaks and transport before accepting.',
      conditions_kn: 'ಬೆಳಗಿನ ಪಾಳಿ. ನೀಡಿದ ಸಾಮಗ್ರಿಯಿಂದ ಸಾರ್ವಜನಿಕ ಪ್ರದೇಶ ಸ್ವಚ್ಛಗೊಳಿಸಿ. ಒಪ್ಪುವ ಮೊದಲು ವಿರಾಮ ಮತ್ತು ಸಾರಿಗೆ ವಿಚಾರಿಸಿ.'
    },
    {
      id: 'pack', type: 'group', district: 'dharwad', count: 5, pay_per_day: 590, status: 'demo', verified: false,
      posted_by: 'seed', contact_email: 'jobs@example.invalid',
      title_en: 'Warehouse packing crew', title_kn: 'ಗೋದಾಮಿನ ಪ್ಯಾಕಿಂಗ್ ತಂಡ',
      employer_en: 'Demo Warehouse Co.', employer_kn: 'ಮಾದರಿ ಗೋದಾಮು ಸಂಸ್ಥೆ',
      conditions_en: 'Day shift. Sort and pack goods. Confirm lifting limits and payment date before accepting.',
      conditions_kn: 'ಹಗಲು ಪಾಳಿ. ಸರಕು ವಿಂಗಡಿಸಿ ಪ್ಯಾಕ್ ಮಾಡಿ. ಒಪ್ಪುವ ಮೊದಲು ಎತ್ತುವ ತೂಕದ ಮಿತಿ ಮತ್ತು ಪಾವತಿ ದಿನ ತಿಳಿಯಿರಿ.'
    },
    {
      id: 'garden', type: 'individual', district: 'belagavi', count: 1, pay_per_day: 560, status: 'demo', verified: false,
      posted_by: 'seed', contact_email: 'jobs@example.invalid',
      title_en: 'Garden assistant', title_kn: 'ತೋಟದ ಸಹಾಯಕ',
      employer_en: 'Demo Garden Services', employer_kn: 'ಮಾದರಿ ತೋಟಗಾರಿಕೆ ಸೇವೆ',
      conditions_en: 'Outdoor morning shift. Assist with watering and general upkeep. Basic equipment is provided in this example.',
      conditions_kn: 'ಹೊರಾಂಗಣ ಬೆಳಗಿನ ಪಾಳಿ. ನೀರುಣಿಸಲು ಮತ್ತು ನಿರ್ವಹಣೆಗೆ ಸಹಾಯ ಮಾಡಿ. ಈ ಉದಾಹರಣೆಯಲ್ಲಿ ಅಗತ್ಯ ಉಪಕರಣ ನೀಡಲಾಗುತ್ತದೆ.'
    }
  ],

  // one clearly labelled sample entry per kind and district; replace with real, checked organisations
  Organisations: ['shg', 'ngo'].reduce((rows, kind) => rows.concat(
    ['bengaluru', 'mysuru', 'dharwad', 'belagavi'].map((district) => ({
      id: kind + '-' + district + '-sample', kind: kind, district: district, verified: false, status: 'sample',
      name_en: 'Local support group (sample)', name_kn: 'ಸ್ಥಳೀಯ ನೆರವು ಗುಂಪು (ಮಾದರಿ)',
      service_en: kind === 'shg'
        ? 'Peer support for savings, paperwork and referrals to local services.'
        : 'Help with reading forms, preparing documents and finding application centres.',
      service_kn: kind === 'shg'
        ? 'ಉಳಿತಾಯ, ದಾಖಲೆ ಸಿದ್ಧತೆ ಮತ್ತು ಸ್ಥಳೀಯ ಸೇವೆಗಳ ಮಾಹಿತಿ ಪಡೆಯಲು ಸಹಾಯ.'
        : 'ಅರ್ಜಿ ಓದಲು, ದಾಖಲೆ ಸಿದ್ಧಪಡಿಸಲು ಮತ್ತು ಅರ್ಜಿ ಕೇಂದ್ರ ಹುಡುಕಲು ನೆರವು.',
      contact_email: 'support@example.invalid',
      hours_en: 'Weekdays, 10 am to 4 pm (example)',
      hours_kn: 'ವಾರದ ಕೆಲಸದ ದಿನಗಳು, ಬೆಳಗ್ಗೆ 10 ರಿಂದ ಸಂಜೆ 4 (ಉದಾಹರಣೆ)'
    }))), []),

  Rights: [
    {
      article: '23', part: 'III', source_url: CONSTITUTION,
      heading_en: 'Freedom from forced labour', heading_kn: 'ಬಲವಂತದ ದುಡಿಮೆಯಿಂದ ಸ್ವಾತಂತ್ರ್ಯ',
      body_en: 'The Constitution prohibits trafficking, begar and similar forms of forced labour. Forcing someone to work in such a way is punishable under law.',
      body_kn: 'ಸಂವಿಧಾನವು ಮಾನವ ಕಳ್ಳಸಾಗಣೆ, ಬೇಗಾರ್ ಮತ್ತು ಇತರ ಬಲವಂತದ ದುಡಿಮೆಯನ್ನು ನಿಷೇಧಿಸುತ್ತದೆ. ಅಂತಹ ಕೆಲಸಕ್ಕೆ ಒತ್ತಾಯಿಸುವುದು ಕಾನೂನಿನ ಪ್ರಕಾರ ಶಿಕ್ಷಾರ್ಹ.'
    },
    {
      article: '24', part: 'III', source_url: CONSTITUTION,
      heading_en: 'Protection from hazardous child labour', heading_kn: 'ಅಪಾಯಕಾರಿ ಬಾಲಕಾರ್ಮಿಕತೆಯಿಂದ ರಕ್ಷಣೆ',
      body_en: 'Children under 14 cannot be employed in a factory, mine or other hazardous work under this article.',
      body_kn: 'ಈ ಅನುಚ್ಛೇದದ ಪ್ರಕಾರ 14 ವರ್ಷಕ್ಕಿಂತ ಕಡಿಮೆ ವಯಸ್ಸಿನ ಮಕ್ಕಳನ್ನು ಕಾರ್ಖಾನೆ, ಗಣಿ ಅಥವಾ ಇತರ ಅಪಾಯಕಾರಿ ಕೆಲಸಕ್ಕೆ ನೇಮಿಸಬಾರದು.'
    },
    {
      article: '19(1)(c), 19(4)', part: 'III', source_url: CONSTITUTION,
      heading_en: 'Freedom to form unions', heading_kn: 'ಸಂಘ ರಚಿಸುವ ಸ್ವಾತಂತ್ರ್ಯ',
      body_en: 'Citizens can form associations, unions or cooperative societies. The Constitution allows certain reasonable restrictions by law.',
      body_kn: 'ನಾಗರಿಕರು ಸಂಘ, ಕಾರ್ಮಿಕ ಸಂಘ ಅಥವಾ ಸಹಕಾರ ಸಂಘ ರಚಿಸಬಹುದು. ಸಂವಿಧಾನವು ಕಾನೂನಿನ ಮೂಲಕ ಕೆಲವು ಸಮಂಜಸ ನಿರ್ಬಂಧಗಳಿಗೆ ಅವಕಾಶ ನೀಡುತ್ತದೆ.'
    },
    {
      article: '39(d)', part: 'IV', source_url: CONSTITUTION,
      heading_en: 'Equal pay for equal work', heading_kn: 'ಸಮಾನ ಕೆಲಸಕ್ಕೆ ಸಮಾನ ವೇತನ',
      body_en: 'The State should direct its policy towards equal pay for equal work for men and women.',
      body_kn: 'ಮಹಿಳೆ ಮತ್ತು ಪುರುಷರಿಗೆ ಸಮಾನ ಕೆಲಸಕ್ಕೆ ಸಮಾನ ವೇತನ ದೊರೆಯುವಂತೆ ರಾಜ್ಯವು ನೀತಿ ರೂಪಿಸಬೇಕು.'
    },
    {
      article: '42', part: 'IV', source_url: CONSTITUTION,
      heading_en: 'Working conditions and maternity relief', heading_kn: 'ಕೆಲಸದ ಪರಿಸ್ಥಿತಿ ಮತ್ತು ಮಾತೃತ್ವ ನೆರವು',
      body_en: 'The State should provide for fair and humane working conditions and maternity relief.',
      body_kn: 'ನ್ಯಾಯಯುತ ಮತ್ತು ಮಾನವೀಯ ಕೆಲಸದ ಪರಿಸ್ಥಿತಿ ಹಾಗೂ ಮಾತೃತ್ವ ನೆರವಿಗೆ ರಾಜ್ಯವು ವ್ಯವಸ್ಥೆ ಮಾಡಬೇಕು.'
    },
    {
      article: '43', part: 'IV', source_url: CONSTITUTION,
      heading_en: 'Living wages and decent living conditions', heading_kn: 'ಜೀವನಕ್ಕೆ ಸಾಕಾಗುವ ವೇತನ ಮತ್ತು ಉತ್ತಮ ಜೀವನ ಪರಿಸ್ಥಿತಿ',
      body_en: 'The State should work towards a living wage, decent living standards, leisure and social and cultural opportunities for workers.',
      body_kn: 'ಕಾರ್ಮಿಕರಿಗೆ ಜೀವನಕ್ಕೆ ಸಾಕಾಗುವ ವೇತನ, ಉತ್ತಮ ಜೀವನಮಟ್ಟ, ವಿಶ್ರಾಂತಿ ಹಾಗೂ ಸಾಮಾಜಿಕ ಮತ್ತು ಸಾಂಸ್ಕೃತಿಕ ಅವಕಾಶ ಒದಗಿಸಲು ರಾಜ್ಯವು ಪ್ರಯತ್ನಿಸಬೇಕು.'
    }
  ]
};
