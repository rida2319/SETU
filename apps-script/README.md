# SETU backend: Google Apps Script + Google Sheets

The backend is one Apps Script file ([Code.gs](Code.gs)) bound to a Google Sheet. The Sheet is the database. The script is deployed as a web app and is the API.

```text
index.html + js/api.js ──POST {action, …}──▶ Apps Script web app (Code.gs)
                                               ├─ Google Sheet tabs  (database)
                                               ├─ CacheService       (OTP state, sessions, rate limits, catalogue)
                                               ├─ LockService        (one write at a time)
                                               ├─ MailApp            (real email OTP)
                                               └─ Script Properties  (SHEET_ID, PEPPER — never in code)
```

With `<meta name="setu-api" content="">` left empty, the site runs as the offline demo (built-in content, demo code `123456`). Nothing in this folder is live until you do the steps below.

## Deploy (about 10 minutes, once)

1. **Create the sheet.** Make a new Google Sheet named `SETU Backend` in your own Google account.
2. **Open Apps Script.** In the sheet, choose **Extensions → Apps Script**. Delete the sample code, paste all of `Code.gs`, and save.
3. **Build the database.** In the function dropdown pick `setup` and click **Run**. Approve the permissions Google asks for: Sheets, sending email as you, and triggers. setup() then:
   - creates the 12 tabs with burgundy headers;
   - fills the catalogue tabs (scholarships, schemes, demo jobs, sample organisations, rights, districts, documents) from the same content as the website;
   - adds dropdowns and checkboxes;
   - stores the sheet id and a random secret (`PEPPER`) in Script Properties;
   - installs a daily `cleanup` trigger.

   It is safe to run again: existing rows are kept and only missing tabs or columns are added.
4. **Check it.** Run `selfTest`. The log shows how many rows each catalogue has and how many emails you can still send today.
5. **Deploy.** Choose **Deploy → New deployment → Web app**, then:
   - *Execute as*: **Me**;
   - *Who has access*: **Anyone**.

   Copy the URL that ends in `/exec`.
6. **Connect the site.** In `index.html` set:
   ```html
   <meta name="setu-api" content="https://script.google.com/macros/s/XXXX/exec">
   ```
   Serve the folder locally (`python -m http.server 8000`) and open `http://localhost:8000`.
7. **Test the health check.** Open `…/exec?action=health` in a browser. It should return `{"ok":true,"service":"setu-backend",…}`.

After any change to Code.gs, publish it with **Deploy → Manage deployments → Edit → Version: New version**. If you skip this, the `/exec` URL keeps serving the old code.

## Tabs

| Tab | Holds | Personal data |
| --- | --- | --- |
| README | How the sheet works | no |
| Users | Registered profiles (one per verified email) | **yes** |
| Sessions | Hashed session tokens with expiry and revocation | yes |
| OTP_Log | OTP events only: sent, verified, mismatch, locked, send_failed | hashed recipient only |
| Scholarships, Schemes | Catalogue. Untick `active` to hide an entry | no |
| Jobs | Listings. `status`: demo, open, pending_review, closed or rejected | employer contact |
| Applications | Job applications and group interest | yes |
| Budgets | One saved budget per user | yes |
| Organisations | SHG/NGO directory. `status`: sample, active or hidden | contact |
| Rights | Constitution articles (Part III or IV) with source link | no |
| Districts, Documents | Reference lists used for validation | no |

Catalogue edits made in the sheet show in the app at once, because `onEdit` clears the cache. Changes made any other way show within 5 minutes; to show them at once, run `clearCache`.

**Moderation:** jobs posted through the API arrive as `pending_review` with `verified` unticked. The app shows them only after you set `status` to `open`. Tick `verified` only after you have actually checked the employer.

## API

Every call is an HTTP POST to the `/exec` URL with `Content-Type: text/plain` and a JSON body `{"action": "...", ...}`. The plain-text type avoids a CORS preflight, which Apps Script cannot answer. Public read actions also work as `GET ?action=…`.

| Action | Auth | Body | Returns |
| --- | --- | --- | --- |
| `health` | – | – | service, version, time |
| `catalog` | – | – | scholarships, schemes, jobs (demo + open), orgs, rights, districts, documents |
| `scholarships` / `schemes` | – | – | `items` |
| `jobs` / `orgs` | – | optional `type`/`kind`, `district` | `items` |
| `otp.send` | – | `channel` (`email`/`phone`), `to` | `expiresInSeconds` |
| `otp.verify` | – | `channel`, `to`, `code` | `ok`, or `mismatch` + `attemptsLeft` |
| `profile.create` | verified email | `profile`, `consent: true` | `token`, `expiresAt`, `profile` |
| `profile.me` | token | – | `profile` |
| `logout` | token | – | revokes the session |
| `budget.get` / `budget.save` | token | `budget` | saved budget / `savedAt` |
| `jobs.post` | token | `job` | `id`, `status: pending_review` |
| `applications.create` | token | `jobId`, `groupSize`, `note` | `id`, `status: submitted` |
| `applications.me` | token | – | your applications |

Errors come back as `{"ok": false, "reason": "...", "field": "..."}`. `js/api.js` turns every reason into an English or Kannada message. The reasons are:

`invalid_field`, `invalid_code`, `mismatch`, `expired`, `locked`, `cooldown`, `too_many_requests`, `rate_limited`, `quota_exhausted`, `send_failed`, `email_not_verified`, `consent_required`, `unauthorized`, `job_unavailable`, `already_applied`, `busy`, `channel_not_configured`, `server_error`.

## Security in this design

- **OTP codes:**
  - generated on the server and never sent to the browser;
  - stored only as a keyed SHA-256 hash for 5 minutes;
  - destroyed after 5 wrong tries;
  - one send per 30 s and at most 5 per hour per recipient.
- **Registration gate:** `profile.create` works only within 30 minutes of a verified email OTP for that same address, and only with explicit consent.
- **Sessions:** a 64-hex random token lasts 24 hours. The sheet stores only its keyed hash. The browser keeps it in `sessionStorage`, so it is gone when the tab closes, and logout revokes it on the server.
- **Server-side validation:**
  - every input is checked: name, DD/MM/YYYY date, email, Indian mobile number, PIN code, gender, document ids from the Documents tab, and integer ranges;
  - cell writes are guarded against formula injection: text beginning with `= + - @` or a digit gets a leading `'`;
  - writes are serialised with LockService;
  - each action has a global per-minute rate limit.
- **Logs:** they never contain codes, tokens or raw email and phone numbers. Errors are logged without request data.
- **Output encoding:** the frontend HTML-escapes all catalogue text from the sheet and drops ids and links that are not `https://`.

**Known limits (be honest about these in a demo):**

- Apps Script cannot see client IP addresses, so rate limits are per recipient and per action, not per device.
- The sheet owner can read every row. Share the spreadsheet with no one.
- A consumer Gmail account can send about **100 emails a day**. When that runs out, the app shows a clear message.
- Phone OTP is **not real**. `otp.send` with `channel: "phone"` returns `channel_not_configured`, and the app falls back to the labelled demo code. To make it real, pick an SMS provider (MSG91, Fast2SMS, Twilio…), put its key in Script Properties, implement `sendSms_()` and make `smsConfigured_()` return `true`.
- Google Sheets is a demo database, not a production one. It is slow (each read is 0.2–1 s), has no row-level security, and its practical limits are tens of thousands of rows and about 30 simultaneous executions. CLAUDE.md §8 keeps Node + Supabase as the production path.

## Maintenance

| Function | When |
| --- | --- |
| `setup()` | First install, and after adding tabs or columns to `SCHEMA` |
| `selfTest()` | Any time, to check the catalogue and email quota |
| `clearCache()` | After bulk catalogue edits made outside the sheet UI |
| `cleanup()` | Runs daily at 03:00. It removes expired or revoked sessions and OTP log rows older than 30 days |

To delete a user, remove their row from Users, plus their Sessions, Budgets and Applications rows.
