# SETU | ಸೇತು — Project instructions

## 1. Mission and scope

SETU is an independent student hackathon prototype for Innovate-X 2.0. It bridges the information and access gap between low-income households, students, daily-wage workers, employers and existing public services. The initial audience is Karnataka; employment discovery can extend across Indian states.

Primary SDG: **1 — No Poverty**. Supporting SDGs: 4 — Quality Education, 8 — Decent Work and Economic Growth, and 10 — Reduced Inequalities.

Core outcomes:
- Simplify scholarship discovery, document preparation and official application procedures.
- Make welfare schemes understandable and help households budget around irregular earnings and benefits they actually receive.
- Help individual workers and groups discover suitable jobs, and employers post requirements across locations.
- Explain worker rights, fair wages, safe recruitment and migration considerations.

This is not a government website, a live recruitment service or an official eligibility authority. Prioritize a small, reliable, demonstrable product over impressive but non-working features. Do not describe poverty as solely a result of poor financial management.

## 2. Current source of truth and integration status

Two frontend versions were supplied. Inspect the actual repository before assuming either has already been integrated.

| Source | Role |
| --- | --- |
| `SETU-Burgundy-website.zip` | Editable main application and approved Burgundy Edition design. Extract its `SETU-Burgundy/` directory as the project root if starting from the archive. |
| `SETU-Burgundy.html` | Standalone build of that application with embedded assets. |
| `SETU-burgundy-preview (2).html` | User-approved new landing page and nine-step registration flow, plus its own alternative service implementations. |

**Latest requested change, not confirmed implemented:** use the uploaded preview's landing and onboarding as the entry point to the Burgundy Edition main application. Preserve the approved main homepage and immersive service pages. The preview is not a request to replace the main application's existing modules with its alternative dashboard. Reuse useful preview data only deliberately, without silently removing existing features.

The supplied main archive contains no Node backend, package manifest, database migrations or automated test suite. The preview includes an optional `/api/profile` request, but it is disabled by default and no corresponding server was supplied. Do not claim that registration, OTP delivery, Google Sheets, government services or employment are connected to a live backend.

## 3. Existing project structure

```text
SETU-Burgundy/
├── index.html       # Shell: header, navigation, language button, #app, footer
├── style.css        # Burgundy design, responsive layouts, retro windows, scenes
├── app.js           # Hash routing, UI rendering, sample data, local persistence
├── motion.js        # Canvas particle bridge and animation lifecycle
├── assets/          # User-supplied local artwork (see section 7)
└── README.txt       # Existing setup instructions; some legacy wording is stale
```

Current technology: vanilla HTML5, CSS, JavaScript, Canvas 2D with perspective projection, and browser `localStorage`. No frontend dependency installation required.

Open the project root in VS Code and use Live Server on `index.html`. Alternatively, serve it with `python -m http.server 8000` if Python is installed, then open `http://localhost:8000`. Direct HTML opening may work but local HTTP is preferable for testing browser storage and future API calls.

Useful existing code entry points:
- `render()` chooses a hash route and invokes its renderer, `featureIntro()`, `decorateWindows()`, `revealFeatures()` and `window.setuMotion()` when available.
- `home()`, `scholarships()`, `schemes()`, `budget()`, `jobs()`, `rights()` render the six routes.
- `t(en, kn)` switches language; `$()` looks up an element by ID; `esc()` escapes dynamic text; `read()` and `save()` use the `setu-` storage prefix.
- `motion.js` owns canvas animation, pointer response, pause, cleanup, reduced-motion support and scroll progress.
- `decorateWindows()` also runs via a mutation observer. Avoid duplicate decorations and mutation loops.

Existing routes: `#home`, `#scholarships`, `#schemes`, `#budget`, `#jobs`, `#rights`. Existing storage keys include `setu-lang`, `setu-docs`, `setu-budget`, `setu-jobs`, `setu-interests`.

## 4. Landing and registration integration (next frontend task)

Use the exact approved landing composition from the preview: split cream layout, editorial headline **“Opportunity belongs to everyone.”**, burgundy bridge scene, SETU logo and Get started CTA. Keep the existing main app's centered animated particle bridge homepage as a separate post-registration destination.

Desired journey:

```text
Landing → Get started → Registration (9 steps) → Welcome → Existing #home
                                                    ↓
                                  Scholarships / Schemes / Budget / Jobs / Rights
```

Registration fields in the preview, in order:
1. First and last name.
2. Date of birth (DD/MM/YYYY).
3. Email address.
4. Email demo OTP.
5. Indian mobile number (10 digits, +91 context).
6. Phone demo OTP.
7. Gender, with an optional specification when Others is selected (required in the current preview when that choice is used).
8. PIN code, Karnataka district and fixed Karnataka state.
9. Document ownership checklist and explicit demo consent.

Document checklist: income certificate, caste certificate, Aadhaar card, PAN card, BPL card, ration card, domicile certificate, NRI certificate, Unique Disability ID. Collect document names/ownership flags only; not identification numbers, scanned documents or bank account details in the prototype. Preserve the clear instruction to use fictional personal details.

Demo OTP: `123456` for both email and phone. The preview's `normalizeOtp()` handles whitespace and common Indic/Arabic digit forms; `fillDemoOtp()` provides a visible autofill button. Preserve that behavior and distinguish simulated OTP checks from actual authentication. Retain name, date, email, phone, district/PIN and consent validation, and back/continue controls.

After successful registration, display the existing welcome animation with the escaped first name, then transition to the original Burgundy Edition `#home` route. Implement a consistent route/session lifecycle. Do not introduce mandatory real identity collection just to view information; a clearly labeled demo/guest option is a reasonable future accessibility enhancement, not an existing requirement.

Integration approach:
- Separate landing/onboarding code into a scoped module or namespace (e.g. `onboarding.js`, `onboarding.css`) rather than pasting two complete HTML documents together.
- Both original scripts declare globals such as `$`, `esc`, `options`, `field`, `home`, and `rights`; the preview also uses a different `$()` contract (CSS selector vs. element ID). Prevent declaration collisions and global CSS leakage.
- Keep one document shell and one application root. Mount/unmount views cleanly; hide the main app chrome on onboarding screens if necessary. Do not leave duplicate `#app`, `#nav`, form IDs, event handlers or animation loops.
- Preview uses `scholarship` (singular) and has budgeting inside Schemes; main app uses `#scholarships` and a separate `#budget`. Map to main routes explicitly and retain the independent Budget page.
- Verify browser back/forward, refresh, direct hash navigation, language toggle and repeated onboarding. Decide and document session persistence; do not silently store personal details permanently.
- Keep `meta[name="setu-api"]` off for a standalone demo. Enable only after a real same-origin backend exists. A failed server request must show a recoverable error, not a fake success.

## 5. Service behavior and current limitations

### Scholarships
- Main app: Karnataka SSP and National Scholarship Portal, education level matching, reusable local document checklists and official links.
- The annual income field in the current main app does not drive a real eligibility decision. Do not represent it as an eligibility engine.
- Preview additionally provides SPDC (diaspora-specific) and KSOU (targeted fee-waiver guidance), board/education-level selections, document status and application steps. Consider these as optional enhancements to integrate without claiming automatic eligibility.
- Use official scheme rules for any eligibility logic; distinguish preparation guidance from actual application submission and verification.

### Government schemes
- Main app: Ration card / ONORC, Gruha Jyothi, Ayushman Bharat, e-Shram and myScheme. Categories: Food, Electricity, Health, Work, Other.
- Preview has more detailed BPL Card, Ration Card, Gruha Jyoti and Gruha Lakshmi information, including documents and application steps.
- **User explicitly requested removal of Agriculture.** Do not reintroduce an Agriculture option or category; the latest main app has also removed Agriculture from its job skill dropdown. Do not remove unrelated food-security schemes.
- Keep assistance descriptions, eligibility caveats, document guidance and official links. Verify rules and dates before updating benefit amounts; no unconditional guarantees.

### Budgeting
- Main app estimates monthly income = daily wage × working days (0–31), subtracts food, rent, electricity, transport and other expenses, then accounts for confirmed savings (capped at expenses). Shows balance and a five-fewer-working-days scenario. Values persist locally.
- Preview adds a scheme-aware budget: combine BPL/ration food savings to avoid double counting; cap food and power savings at the corresponding expenses; add only cash actually received. Preserve irregular-income planning if integrating this feature.
- Keep inputs nonnegative, handle zero/empty values, format INR and support negative balances. Avoid misleading guaranteed savings or fixed budget allocations for households that cannot cover essentials.

### Jobs
- Main app: sample and locally posted listings, skill/state/city search, group-size filtering, saved interests and employer posting. Supports individual and group recruitment.
- Sample states include Karnataka, Maharashtra, Tamil Nadu, Telangana, Kerala and Gujarat. Karnataka is the initial focus, not a restriction on the interstate vision.
- Existing skills: Construction, Welding, Driving, Tailoring, Warehouse, Other.
- Clearly label all demo listings/pay figures and local posts. Do not label an employer or vacancy as verified unless there is a real verification workflow.
- For future production, show clear pay units, working hours, headcount, safety arrangements, location, accommodation, deductions and application status. No recruitment deposits or requests for OTPs.

### Worker rights
- Main app explains applicable minimum wages, safe recruitment and moving across states. Preview contains expanded constitutional and labour-code references; verify any legal content against current official sources before publishing or adding numeric rates.
- Distinguish fundamental rights, policy principles and statutory protections. No claim that a single nationwide wage applies to every worker. Show links to relevant authorities, not legal guarantees.

## 6. Approved design system — non-negotiable unless user requests changes

Use the Burgundy & Cream reference throughout the interface. No reversion to blue/lavender accents or animations. Existing CSS retains legacy variable names (`--blue`, `--navy`, `--ice`, `--lavender`) but their values are burgundy/cream; if renaming, update all references consistently.

| Token | Hex | Suggested role |
| --- | --- | --- |
| Burgundy | `#800020` | Primary action, key accents |
| Vintage Burgundy | `#9B1D30` | Hover/focus, accents |
| Wine Red | `#B0303C` | Accent, animated highlights |
| Oxblood | `#5E0F1A` | Secondary dark surfaces/text |
| Dark Burgundy | `#3B0A12` | Main dark text, nav/hero |
| Cream | `#FFF5E1` | Primary light background |
| Ivory Cream | `#F7ECD4` | Light cards |
| Soft Cream | `#EFE2C6` | Subtle surfaces |
| Warm Cream | `#E6D7B9` | Tinted panels |
| Dark Cream | `#DCC8A3` | Borders and decorative details |

- Homepage: preserve the existing editorial layout and typography, headline **“A bridge to a better tomorrow.”**, centrally positioned interactive particle suspension bridge, floating service windows, imagery and spacing. Do not replace the central bridge with a generic hero illustration or dashboard.
- Subpages: preserve immersive rounded scene frames, prominent central imagery, vertical navigation, glass-like floating panels and primary action scrolling to usable tools below the hero. Keep the imagery relevant and the artwork unobscured.
- Forms and content boxes: preserve the established retro desktop-window style (striped title bars, filename-like labels, thin borders, restrained offset shadows); the new landing wizard uses the preview's ornamental double-line framing. Avoid overdecorating every line of text.
- Use serif editorial display headings and highly readable body text. Maintain sufficient whitespace and visual hierarchy. Avoid overlapping content, excessive animations and unrelated UI changes.
- Preserve local artwork in its original colours unless requested; recolour the interface and particle animation rather than applying filters indiscriminately to user images.
- Maintain responsive layouts for phone, tablet and desktop; visible keyboard focus, readable contrast, meaningful labels, image alt text, semantic buttons and navigation, and `prefers-reduced-motion` support. Keep pause controls and clean up animation frames on navigation. Update both English and Kannada for new main-app UI where practical; preview onboarding is currently English.

## 7. Asset mapping

Do not replace or crop out the supplied subject arbitrarily. Preserve relative paths and use responsive image sizing.

| Service | Main homepage feature asset(s) | Immersive central asset |
| --- | --- | --- |
| Scholarships | `assets/graduate.webp`, `assets/scholarship.jpg` | `assets/education-scene.webp` (graduation ceremony) |
| Welfare schemes | `assets/welfare.webp` | `assets/welfare-scene.jpg` (latest red business/team silhouette image, not the older city skyline) |
| Budget | `assets/budget.jpg` | `assets/budget-scene.webp` (hands reaching for money) |
| Jobs | `assets/jobs.webp` | `assets/employment-scene.webp` (neon WORK sign) |
| Worker rights | `assets/workers.jpg` | `assets/rights-scene.jpg` (court/gavel collage) |

Some supplied images are low-resolution; do not pretend to have increased their original detail. Before public release, confirm image usage rights and replace unlicensed stock artwork rather than removing watermarks. Verify Welfare scene alt text: the older implementation may still describe a skyline even after the replacement. Update stale README/alt descriptions when touching that feature.

## 8. Backend

### 8a. Hackathon backend (written, deployment pending)

Decision (2026-12-09, approved by the user): for the hackathon, the backend is a **Google Apps Script web app with a Google Sheet as the database**. Node is not installed on the dev machine, and this matches the team's stack.

- `apps-script/Code.gs` holds the API router, validation, real email OTP (hashed, TTL, attempt and send limits), hashed session tokens, catalogue cache, LockService writes, formula-injection guard, a self-installing `setup()` (tabs, headers, seed data copied from `index.html`), daily `cleanup()` and `selfTest()`.
- `apps-script/README.md` covers deploy steps, tabs, the API reference, security and known limits.
- `js/api.js` is the client. It is enabled only when `meta[name="setu-api"]` holds a `https://script.google.com/macros/s/…/exec` URL. When it is empty (the default), the site is the unchanged offline demo with code `123456`.
- **Phone OTP stays a labelled demo** until an SMS provider is configured (`sendSms_`/`smsConfigured_`).
- `index.html` is the former `SETU FINAL FRONTEND`; the original is in `backup/`. `js/otp.js` and the older green-theme `js/*.js` and `css/style.css` are unused leftovers.
- Do not claim the backend is live until the `/exec` URL has been deployed and tested end to end.

### 8b. Production plan (not implemented)

Preferred direction from project discussions: Node.js + Express REST API, PostgreSQL via Supabase, with the existing vanilla frontend retained. Avoid a framework rewrite unless explicitly requested. Supabase Auth or a vetted OTP provider can support real authentication later; Google Sheets is only an optional demonstration sink if configured and appropriate, not a required production database.

Suggested incremental sequence:
1. Integrate and test the landing/registration flow with the existing app locally.
2. Add an Express server serving static assets and JSON endpoints; configure environment variables and provide a documented local startup command.
3. Create migrations and authentication/authorization for users, students, workers and employers; keep demo access separate from real authentication.
4. Add profile and document ownership records, scheme/scholarship catalogues, budget records, jobs and applications with ownership constraints.
5. Replace local storage module by module with API calls, preserving UI and providing loading, empty, offline and error states. Keep local demo mode working.
6. Add employer posting, worker application/group matching and clear verification status; test access controls, input validation and persistence.
7. Add official integrations only when access, permissions, supported interfaces and current requirements have been verified.

Proposed API contracts (design suggestions, not existing routes):

| Method / route | Purpose |
| --- | --- |
| `GET /api/health` | Server readiness |
| `POST /api/profile` | Consent-aware demo or authenticated profile creation (matches preview path) |
| `GET /api/profile/me` | Read authenticated user's profile |
| `GET /api/scholarships` | Catalogue and documented filters |
| `GET /api/schemes` | Welfare catalogue and documented filters |
| `GET`, `PUT /api/budget` | Read/save authenticated household budget |
| `GET`, `POST /api/jobs` | Search jobs / authorized employer posting |
| `POST /api/jobs/:id/applications` | Authorized application or group interest |
| `GET /api/applications/me` | Current user's application records |

Potential data entities: profiles, document_flags, scholarships, welfare_schemes, budget_records, jobs, job_applications, employer_verifications. Use stable IDs, timestamps and explicit ownership. Keep eligibility criteria versioned and sources attributable; do not invent official API capabilities.

## 9. Security, privacy and data correctness

- Prototype must use fictional personal details. Do not collect full Aadhaar/PAN numbers, certificate scans, bank credentials or real OTPs for the demonstration.
- Never expose Supabase service-role keys, database credentials, SMS tokens or Google credentials to the frontend or commit them. Use `.env` locally, `.env.example` with placeholders, and `.gitignore` for secrets.
- Do not treat browser storage, a hard-coded OTP, role selectors or client-side filters as security boundaries. For real accounts use server-side authorization, scoped access/RLS, secure sessions, rate limits and a real OTP flow with expiry and attempt limits.
- Validate on the server as well as the client, escape user text in rendered HTML, use parameterized queries and restrict write access. Avoid logging personal data, OTPs or secrets. Provide clear consent, deletion/retention policy and minimal collection before any production rollout.
- Never fabricate verified eligibility, live government submission, employer verification, job availability or dataset save success. Use real official URLs and review current requirements before changing legal/scheme content.
- For external links opened in a new tab, retain `rel="noopener noreferrer"`.

## 10. Development workflow and acceptance checks

Before editing, read the relevant source and identify exactly which feature the user wants changed. Preserve unrelated approved UI, images and behavior. Prefer focused patches; do not regenerate the whole app for small changes. Keep backups or use version control. No unrequested dependency additions, schema changes, external integrations or deployments. Document new files, dependencies, decisions, limitations and run commands. If producing both an editable project and standalone build, regenerate the standalone from the same source and verify asset embedding and parity.

Minimum verification after changes:
- Run `node --check app.js` and `node --check motion.js` if Node is installed; check all new JavaScript files too. Syntax checks alone do not prove UI behavior.
- Test landing first view, registration back/continue, invalid and valid inputs, both demo OTP steps (`123456`, autofill and wrong-code rejection), document selection, consent, welcome and correct transition to `#home`.
- Test each main route and all navigation links, direct hashes, browser refresh/back/forward, English/Kannada switch, checklist storage, job filters and employer posting, and budget changes (including zero income, expenses above income, savings caps and 31-day limit).
- Check desktop and narrow mobile layouts, no overflow/overlap, correct central artwork, no Agriculture option, responsive canvas, pause/reduced-motion, and keyboard navigation.
- Check browser console for errors, network for missing assets, and no duplicate animation loops or IDs. For backend changes test success/failure, unauthenticated and unauthorized requests, data validation and user isolation. Use only fictional test records.
- Explicitly disclose checks not run and distinguish source inspection, static validation, browser testing and live integration. Do not claim a completed merge or live backend until verified.

## 11. Official references already present in the project

Use these as starting points; confirm current destination and rules when editing scheme or legal content.

- Karnataka State Scholarship Portal: https://ssp.karnataka.gov.in/
- National Scholarship Portal: https://scholarships.gov.in/
- Karnataka citizen services: https://sevaone.karnataka.gov.in/services/
- Karnataka guarantee schemes: https://sevasindhugs.karnataka.gov.in/
- Karnataka Ahara: https://www.ahara.karnataka.gov.in/
- Ayushman Bharat beneficiary portal: https://beneficiary.nha.gov.in/
- e-Shram: https://eshram.gov.in/
- myScheme: https://www.myscheme.gov.in/
- National Career Service: https://www.ncs.gov.in/
- Karnataka Labour Department: https://labour.karnataka.gov.in/
- National Food Security portal: https://nfsa.gov.in/

## 12. Future expansion (optional)

Consider verified scheme integrations, multilingual voice guidance/low-data access, and an IVR channel for users without reliable internet. These are possible future extensions, not part of the supplied working frontend. Keep the current hackathon demo stable before broadening scope.
