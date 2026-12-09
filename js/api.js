/* ============================================================================
   SETU — API client for the Apps Script backend
   Off by default. Turn it on by putting the deployed web-app URL in
     <meta name="setu-api" content="https://script.google.com/macros/s/…/exec">
   With it off (or unreachable) the app runs as the offline demo and never
   pretends a server call succeeded.
   ========================================================================== */
(function () {
  'use strict';

  var meta = document.querySelector('meta[name="setu-api"]');
  var endpoint = ((meta && meta.content) || '').trim();
  var enabled = /^https:\/\/script\.google\.com\/macros\/s\/[\w-]+\/exec$/.test(endpoint);
  var TOKEN_KEY = 'setu-session'; // sessionStorage: cleared when the tab closes

  /* POST with Content-Type text/plain is a "simple" request, so the browser
     sends no CORS preflight (Apps Script cannot answer one). */
  function call(action, payload, timeoutMs) {
    if (!enabled) return Promise.resolve({ ok: false, reason: 'api_disabled' });
    var body = Object.assign({}, payload || {}, { action: action });
    var ctrl = new AbortController();
    var timer = setTimeout(function () { ctrl.abort(); }, timeoutMs || 20000);
    return fetch(endpoint, {
      method: 'POST',
      headers: { 'Content-Type': 'text/plain;charset=utf-8' },
      body: JSON.stringify(body),
      signal: ctrl.signal
    }).then(function (res) {
      if (!res.ok) return { ok: false, reason: 'http_' + res.status };
      return res.json().catch(function () { return { ok: false, reason: 'bad_response' }; });
    }).catch(function (err) {
      return { ok: false, reason: err && err.name === 'AbortError' ? 'timeout' : 'network' };
    }).finally(function () { clearTimeout(timer); });
  }

  function token() { try { return sessionStorage.getItem(TOKEN_KEY) || ''; } catch (e) { return ''; } }
  function setToken(v) { try { sessionStorage.setItem(TOKEN_KEY, v); } catch (e) {} }
  function clearToken() { try { sessionStorage.removeItem(TOKEN_KEY); } catch (e) {} }

  // signed-in call: adds the token, and drops it if the server says it is no longer valid
  function authed(action, payload) {
    var t = token();
    if (!t) return Promise.resolve({ ok: false, reason: 'unauthorized' });
    return call(action, Object.assign({}, payload || {}, { token: t })).then(function (r) {
      if (r && r.reason === 'unauthorized') clearToken();
      return r;
    });
  }

  var FIELDS = {
    first: ['first name', 'ಮೊದಲ ಹೆಸರು'], last: ['last name', 'ಕೊನೆಯ ಹೆಸರು'], birth: ['date of birth', 'ಹುಟ್ಟಿದ ದಿನಾಂಕ'],
    email: ['email address', 'ಇಮೇಲ್ ವಿಳಾಸ'], phone: ['mobile number', 'ಮೊಬೈಲ್ ಸಂಖ್ಯೆ'], gender: ['gender', 'ಲಿಂಗ'],
    genderOther: ['gender details', 'ಲಿಂಗದ ವಿವರ'], pin: ['PIN code', 'ಪಿನ್ ಕೋಡ್'], district: ['district', 'ಜಿಲ್ಲೆ'],
    state: ['state', 'ರಾಜ್ಯ'], documents: ['documents', 'ದಾಖಲೆಗಳು'], code: ['code', 'ಕೋಡ್']
  };

  // a plain-language message for every reason the server or network can give
  function message(r, lang) {
    var kn = lang === 'kn';
    var m = function (en, k) { return kn ? k : en; };
    r = r || {};
    switch (r.reason) {
      case 'network': return m('Could not reach the SETU server. Check your connection and try again.', 'ಸೇತು ಸರ್ವರ್ ತಲುಪಲಾಗಲಿಲ್ಲ. ಸಂಪರ್ಕ ಪರಿಶೀಲಿಸಿ ಮತ್ತೆ ಪ್ರಯತ್ನಿಸಿ.');
      case 'timeout': return m('The server took too long to answer. Please try again.', 'ಸರ್ವರ್ ಉತ್ತರಿಸಲು ತಡವಾಯಿತು. ಮತ್ತೆ ಪ್ರಯತ್ನಿಸಿ.');
      case 'rate_limited':
      case 'too_many_requests': return m('Too many attempts right now. Wait a few minutes and try again.', 'ಈಗ ಹೆಚ್ಚು ಪ್ರಯತ್ನಗಳಾಗಿವೆ. ಕೆಲವು ನಿಮಿಷ ಕಾದು ಮತ್ತೆ ಪ್ರಯತ್ನಿಸಿ.');
      case 'cooldown': return m('Please wait ' + (r.waitSeconds || 30) + ' seconds before asking for a new code.', 'ಹೊಸ ಕೋಡ್ ಕೇಳುವ ಮೊದಲು ' + (r.waitSeconds || 30) + ' ಸೆಕೆಂಡು ಕಾಯಿರಿ.');
      case 'mismatch': return m('That code is not correct. ' + (r.attemptsLeft != null ? r.attemptsLeft + ' attempt(s) left.' : ''), 'ಕೋಡ್ ಸರಿಯಿಲ್ಲ. ' + (r.attemptsLeft != null ? 'ಇನ್ನು ' + r.attemptsLeft + ' ಪ್ರಯತ್ನ ಉಳಿದಿದೆ.' : ''));
      case 'expired': return m('This code has expired. Go back and ask for a new one.', 'ಈ ಕೋಡ್‌ನ ಅವಧಿ ಮುಗಿದಿದೆ. ಹಿಂದೆ ಹೋಗಿ ಹೊಸ ಕೋಡ್ ಕೇಳಿ.');
      case 'locked': return m('Too many wrong codes. Go back and ask for a new one.', 'ಹಲವು ತಪ್ಪು ಕೋಡ್‌ಗಳು. ಹಿಂದೆ ಹೋಗಿ ಹೊಸ ಕೋಡ್ ಕೇಳಿ.');
      case 'invalid_code': return m('Enter the 6-digit code from the email.', 'ಇಮೇಲ್‌ನಲ್ಲಿರುವ 6 ಅಂಕೆಯ ಕೋಡ್ ನಮೂದಿಸಿ.');
      case 'send_failed': return m('We could not send the code. Check the address and try again.', 'ಕೋಡ್ ಕಳುಹಿಸಲಾಗಲಿಲ್ಲ. ವಿಳಾಸ ಪರಿಶೀಲಿಸಿ ಮತ್ತೆ ಪ್ರಯತ್ನಿಸಿ.');
      case 'quota_exhausted': return m('The demo has reached today’s email limit. Please try again tomorrow.', 'ಇಂದಿನ ಇಮೇಲ್ ಮಿತಿ ಮುಗಿದಿದೆ. ನಾಳೆ ಮತ್ತೆ ಪ್ರಯತ್ನಿಸಿ.');
      case 'email_not_verified': return m('Your email is not verified yet. Go back to the email step and verify it again.', 'ನಿಮ್ಮ ಇಮೇಲ್ ಇನ್ನೂ ಪರಿಶೀಲನೆಯಾಗಿಲ್ಲ. ಇಮೇಲ್ ಹಂತಕ್ಕೆ ಹಿಂದೆ ಹೋಗಿ ಮತ್ತೆ ಪರಿಶೀಲಿಸಿ.');
      case 'consent_required': return m('Please tick the consent box to save your details.', 'ವಿವರ ಉಳಿಸಲು ಒಪ್ಪಿಗೆ ಚೌಕವನ್ನು ಗುರುತಿಸಿ.');
      case 'unauthorized': return m('Your session has ended. Please register again.', 'ನಿಮ್ಮ ಅವಧಿ ಮುಗಿದಿದೆ. ದಯವಿಟ್ಟು ಮತ್ತೆ ನೋಂದಾಯಿಸಿ.');
      case 'busy': return m('The server is busy. Please try again in a moment.', 'ಸರ್ವರ್ ಕಾರ್ಯನಿರತವಾಗಿದೆ. ಸ್ವಲ್ಪ ಸಮಯದ ನಂತರ ಪ್ರಯತ್ನಿಸಿ.');
      case 'invalid_field':
        var f = FIELDS[r.field];
        return f ? m('Please check your ' + f[0] + '.', 'ದಯವಿಟ್ಟು ನಿಮ್ಮ ' + f[1] + ' ಪರಿಶೀಲಿಸಿ.')
                 : m('Please check the details you entered.', 'ನೀವು ನಮೂದಿಸಿದ ವಿವರ ಪರಿಶೀಲಿಸಿ.');
      default: return m('Something went wrong on the server. Please try again.', 'ಸರ್ವರ್‌ನಲ್ಲಿ ತೊಂದರೆಯಾಯಿತು. ಮತ್ತೆ ಪ್ರಯತ್ನಿಸಿ.');
    }
  }

  window.SetuApi = {
    enabled: enabled, endpoint: enabled ? endpoint : '',
    call: call, authed: authed, token: token, setToken: setToken, clearToken: clearToken, message: message
  };
})();
