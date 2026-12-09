/* ============================================================
   SETU — OTP module
   - Email OTP:  real delivery via Google Apps Script web app
                 (server generates, emails and verifies the code;
                  the code never reaches the browser).
   - Phone OTP:  genuine crypto-random code shown on screen
                 (no SMS backend in a static demo).
   - Fallback:   if the Apps Script endpoint is not configured or
                 unreachable, email also falls back to an on-screen
                 crypto code so a demo never dead-ends.

   Configure by setting window.SETU_OTP_CONFIG.endpoint to your
   deployed Apps Script /exec URL BEFORE this file loads. See
   /apps-script/README.md for the 15-minute setup.
   ============================================================ */
(function () {
  "use strict";

  var CFG = Object.assign(
    {
      endpoint: "",            // paste Apps Script /exec URL to enable real email
      ttlMs: 5 * 60 * 1000,    // code lifetime (fallback mode)
      maxAttempts: 5,          // wrong tries before lockout (fallback mode)
      resendCooldownMs: 30 * 1000,
      codeLength: 4
    },
    window.SETU_OTP_CONFIG || {}
  );

  // per-recipient session state (memory only; cleared on verify/expiry)
  var state = new Map();
  var keyOf = function (channel, to) {
    return channel + ":" + String(to).toLowerCase().trim();
  };

  /* Unbiased crypto-random numeric code of CFG.codeLength digits. */
  function randomCode(len) {
    var max = Math.pow(10, len);
    var limit = Math.floor(0xffffffff / max) * max; // rejection bound to kill modulo bias
    var buf = new Uint32Array(1);
    var x;
    do {
      crypto.getRandomValues(buf);
      x = buf[0];
    } while (x >= limit);
    return String(x % max).padStart(len, "0");
  }

  /* Simple (preflight-free) POST so Apps Script accepts it cross-origin. */
  function postJSON(payload) {
    return fetch(CFG.endpoint, {
      method: "POST",
      headers: { "Content-Type": "text/plain;charset=utf-8" },
      body: JSON.stringify(payload)
    }).then(function (res) {
      if (!res.ok) throw new Error("HTTP " + res.status);
      return res.json();
    });
  }

  /* ---- send a code ----
     returns { ok, mode:'server'|'fallback', code? (fallback only),
               expiresAt } or { ok:false, reason:'cooldown', waitMs } */
  function send(opts) {
    opts = opts || {};
    var channel = opts.channel || "email";
    var to = opts.to;
    if (!to) return Promise.reject(new Error("Recipient required"));

    var key = keyOf(channel, to);
    var now = Date.now();
    var prev = state.get(key);
    if (prev && now - prev.lastSentAt < CFG.resendCooldownMs) {
      return Promise.resolve({
        ok: false,
        reason: "cooldown",
        waitMs: CFG.resendCooldownMs - (now - prev.lastSentAt)
      });
    }

    function fallback() {
      var code = randomCode(CFG.codeLength);
      state.set(key, {
        mode: "fallback",
        code: code,
        attempts: 0,
        lastSentAt: now,
        expiresAt: now + CFG.ttlMs
      });
      return { ok: true, mode: "fallback", code: code, expiresAt: now + CFG.ttlMs };
    }

    // Real email path (server owns the code). Phone is always on-screen.
    if (channel === "email" && CFG.endpoint) {
      return postJSON({ action: "send", channel: channel, to: to })
        .then(function (r) {
          if (r && r.ok) {
            var exp = now + (r.expiresInSeconds ? r.expiresInSeconds * 1000 : CFG.ttlMs);
            state.set(key, { mode: "server", lastSentAt: now, expiresAt: exp });
            return { ok: true, mode: "server", expiresAt: exp };
          }
          return fallback(); // server said no — keep the demo alive
        })
        .catch(function () {
          return fallback(); // offline / endpoint down
        });
    }

    return Promise.resolve(fallback());
  }

  /* ---- verify a code ----
     returns { ok } or { ok:false, reason, attemptsLeft? } */
  function verify(opts) {
    opts = opts || {};
    var channel = opts.channel || "email";
    var to = opts.to;
    var code = String(opts.code || "").trim();
    var key = keyOf(channel, to);
    var rec = state.get(key);

    if (!rec) return Promise.resolve({ ok: false, reason: "expired" });

    if (rec.mode === "server") {
      return postJSON({ action: "verify", channel: channel, to: to, code: code })
        .then(function (r) {
          if (r && r.ok) {
            state.delete(key);
            return { ok: true };
          }
          return { ok: false, reason: (r && r.reason) || "mismatch", attemptsLeft: r && r.attemptsLeft };
        })
        .catch(function () {
          return { ok: false, reason: "network" };
        });
    }

    // fallback (client-side) verification
    if (Date.now() > rec.expiresAt) {
      state.delete(key);
      return Promise.resolve({ ok: false, reason: "expired" });
    }
    if (rec.attempts >= CFG.maxAttempts) {
      state.delete(key);
      return Promise.resolve({ ok: false, reason: "locked" });
    }
    if (code === rec.code) {
      state.delete(key);
      return Promise.resolve({ ok: true });
    }
    rec.attempts++;
    return Promise.resolve({
      ok: false,
      reason: "mismatch",
      attemptsLeft: CFG.maxAttempts - rec.attempts
    });
  }

  /* ---- resend-cooldown helper for UI timers ---- */
  function canResend(opts) {
    opts = opts || {};
    var rec = state.get(keyOf(opts.channel || "email", opts.to));
    if (!rec) return { ok: true, waitMs: 0 };
    var wait = CFG.resendCooldownMs - (Date.now() - rec.lastSentAt);
    return wait > 0 ? { ok: false, waitMs: wait } : { ok: true, waitMs: 0 };
  }

  window.OTP = { send: send, verify: verify, canResend: canResend, config: CFG };
})();
