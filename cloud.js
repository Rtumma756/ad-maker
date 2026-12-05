/* AdMaker cloud store — Supabase (same project as Accounting & Payroll).
   Zero deps except the official Supabase JS client (loaded from a CDN
   in index.html — the 223KB bundle is too big to ship in the deploy,
   and auth needs it for the magic-link / OAuth flows; if it fails to
   load, sign-in is simply unavailable and the app keeps working).
   Identity, two tracks:
   * Signed in (Supabase Auth): rows carry user_id = auth.uid(), the
     session token goes in the Authorization header, and RLS lets only
     that user read/write their rows on ANY device. Signing in adopts
     this browser's unsigned rows (user_id set, device_id cleared).
   * Not signed in: each browser has a random device id, sent as the
     `x-device-id` header; RLS only allows rows whose device_id matches
     and whose user_id is NULL. Sync codes link two unsigned browsers.
   Every method fails soft ({ ok:false, error }) — the app always keeps
   working on browser storage when the cloud is missing, unreachable,
   or not set up yet. Images are files in the private `admaker-images`
   bucket; the database holds only the storage path, never a data URL. */
(function () {
  'use strict';

  var DEVICE_LS_KEY = 'admaker-device';
  var CLOUD_DB = 'admaker-cloud-db';
  var SYNC_CODE_TTL_MS = 10 * 60 * 1000; // codes live 10 minutes
  var SYNC_CODE_ALPHABET = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789'; // no 0/O/1/I/l
  var APP_URL = 'https://ad-maker-rtumma756.vercel.app/';
  // The magic-link / OAuth redirect is pinned to the live app, like the
  // Accounting app does — without it Supabase falls back to the
  // project's Site URL, which was never set, and links land on
  // localhost instead.
  var PKCE_VERIFIER_ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-._~';

  /* ---- pure helpers (also unit-tested in node) ---- */
  function makeCode(random) {
    var rand = random || Math.random;
    var out = '';
    for (var i = 0; i < 8; i++) out += SYNC_CODE_ALPHABET[Math.floor(rand() * SYNC_CODE_ALPHABET.length)];
    return out;
  }
  function storagePath(deviceId, adId, ext) {
    return deviceId + '/' + adId + '.' + (ext || 'jpg');
  }
  function isSeedId(id) {
    return typeof id === 'string' && id.indexOf('seed-') === 0;
  }
  function extFromDataUrl(dataUrl) {
    var m = /^data:image\/(png|jpeg|jpg|webp);/i.exec(dataUrl || '');
    if (!m) return 'jpg';
    return m[1].toLowerCase() === 'jpeg' ? 'jpg' : m[1].toLowerCase();
  }
  function mimeFromDataUrl(dataUrl) {
    var m = /^data:(image\/[a-z]+);/i.exec(dataUrl || '');
    return m ? m[1].toLowerCase() : 'image/jpeg';
  }
  function isValidEmail(s) {
    return typeof s === 'string' && /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(s.trim());
  }
  // Storage owner prefix: the account id when signed in, the device id
  // when not. Images for account ads live under <user-id>/, unsigned
  // ones under <device-id>/ — the bucket policies allow either.
  function ownerPrefix(user, deviceId) {
    return (user && user.id) ? user.id : deviceId;
  }
  function pkceVerifier(random) {
    var rand = random || Math.random;
    var out = '';
    for (var i = 0; i < 64; i++) out += PKCE_VERIFIER_ALPHABET[Math.floor(rand() * PKCE_VERIFIER_ALPHABET.length)];
    return out;
  }
  function base64url(bytes) {
    var bin = '';
    for (var i = 0; i < bytes.length; i++) bin += String.fromCharCode(bytes[i]);
    var b64 = (typeof btoa !== 'undefined') ? btoa(bin) : Buffer.from(bin, 'binary').toString('base64');
    return b64.replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
  }
  // Strip the auth params Supabase leaves in the URL after a magic-link
  // / OAuth landing (code, tokens) so a reload does not re-process them.
  // Only called when such params are present; other params are kept.
  function cleanAuthUrl(href) {
    try {
      var u = new URL(href);
      var authKeys = ['code', 'access_token', 'refresh_token', 'token_hash', 'type', 'expires_in', 'expires_at', 'token_type'];
      var touched = false;
      authKeys.forEach(function (k) { if (u.searchParams.has(k)) { u.searchParams.delete(k); touched = true; } });
      if (u.hash && /(^|[#&])access_token=/.test(u.hash)) { u.hash = ''; touched = true; }
      return touched ? u.toString() : href;
    } catch (e) { return href; }
  }
  function hasAuthParams(href) {
    return /[?#](code|access_token|token_hash)=/.test(href || '');
  }

  var Pure = { makeCode: makeCode, storagePath: storagePath, isSeedId: isSeedId, extFromDataUrl: extFromDataUrl, mimeFromDataUrl: mimeFromDataUrl, isValidEmail: isValidEmail, ownerPrefix: ownerPrefix, pkceVerifier: pkceVerifier, base64url: base64url, cleanAuthUrl: cleanAuthUrl, hasAuthParams: hasAuthParams };

  /* ---- device id: localStorage + IndexedDB mirror (separate DB, so
     it can never clash with the app's admaker-db v1) ---- */
  function idbOpen() {
    return new Promise(function (resolve, reject) {
      var req = indexedDB.open(CLOUD_DB, 1);
      req.onupgradeneeded = function () { req.result.createObjectStore('meta'); };
      req.onsuccess = function () { resolve(req.result); };
      req.onerror = function () { reject(req.error); };
    });
  }
  function idbGetMeta(key) {
    return idbOpen().then(function (db) {
      return new Promise(function (resolve, reject) {
        var r = db.transaction('meta', 'readonly').objectStore('meta').get(key);
        r.onsuccess = function () { db.close(); resolve(r.result); };
        r.onerror = function () { reject(r.error); };
      });
    });
  }
  function idbPutMeta(key, value) {
    return idbOpen().then(function (db) {
      return new Promise(function (resolve, reject) {
        var tx = db.transaction('meta', 'readwrite');
        tx.objectStore('meta').put(value, key);
        tx.oncomplete = function () { db.close(); resolve(); };
        tx.onerror = function () { reject(tx.error); };
      });
    });
  }
  function newDeviceId() {
    try {
      if (typeof crypto !== 'undefined' && crypto.randomUUID) return 'dev-' + crypto.randomUUID();
    } catch (e) {}
    var s = '';
    for (var i = 0; i < 32; i++) s += 'abcdef0123456789'[Math.floor(Math.random() * 16)];
    return 'dev-' + s;
  }
  function lsGet(k) { try { return localStorage.getItem(k); } catch (e) { return null; } }
  function lsSet(k, v) { try { localStorage.setItem(k, v); } catch (e) {} }

  /* ---- client ---- */
  var AdCloud = {
    configured: false,
    status: 'off', // off | on | setup | error — shown in My ads
    lastError: null,
    url: '',
    key: '',
    deviceId: '',
    // Auth (Supabase Auth, via the CDN client in index.html).
    authClient: null,
    authReady: false,
    authError: null,
    user: null, // { id, email } when signed in, else null
    accessToken: '',
    googleAvailable: null, // true | false | null (unknown / not probed)
    onSignIn: null, // app wires: adopt + reload cloud ads
    onSignOut: null, // app wires: re-render account area + status

    init: async function () {
      try {
        var ctrl = new AbortController();
        var timer = setTimeout(function () { ctrl.abort(); }, 5000);
        var r;
        try {
          r = await fetch('/api/config', { signal: ctrl.signal });
        } finally { clearTimeout(timer); }
        if (!r.ok) { this.status = 'off'; return { configured: false }; }
        var cfg = await r.json();
        if (!cfg.configured) { this.status = 'off'; return { configured: false }; }
        this.url = cfg.url;
        this.key = cfg.key;
        this.configured = true;
        await this.ensureDeviceId();
        this.status = 'on';
        return { configured: true };
      } catch (e) {
        this.configured = false;
        this.status = 'off';
        this.lastError = 'unreachable';
        return { configured: false };
      }
    },

    ensureDeviceId: async function () {
      var id = lsGet(DEVICE_LS_KEY);
      if (!id) {
        try { id = await idbGetMeta('deviceId'); } catch (e) { id = null; }
      }
      if (!id) {
        id = newDeviceId();
        try { await idbPutMeta('deviceId', id); } catch (e) {}
      }
      lsSet(DEVICE_LS_KEY, id);
      this.deviceId = id;
      return id;
    },

    setDeviceId: async function (id) {
      this.deviceId = id;
      lsSet(DEVICE_LS_KEY, id);
      try { await idbPutMeta('deviceId', id); } catch (e) {}
    },

    headers: function (extra) {
      var h = {
        apikey: this.key,
        // Signed in: the session token, so RLS sees auth.uid(). Not
        // signed in: the publishable key, so only the device-id
        // policies can match.
        Authorization: 'Bearer ' + (this.accessToken || this.key),
        'x-device-id': this.deviceId,
      };
      if (extra) for (var k in extra) h[k] = extra[k];
      return h;
    },

    rest: function (path) { return this.url + '/rest/v1' + path; },

    /* ---- Supabase Auth ---- */
    setUser: function (user, accessToken) {
      this.user = user || null;
      this.accessToken = accessToken || '';
    },

    // Call after init(). Restores the session (the client persists it
    // in localStorage), subscribes to sign-in/out, and cleans the
    // magic-link params out of the URL once the session is read.
    initAuth: async function () {
      if (!this.configured) return { signedIn: false };
      if (typeof window === 'undefined' || !window.supabase || !window.supabase.createClient) {
        this.authReady = false;
        this.authError = 'library_missing';
        return { signedIn: false };
      }
      try {
        this.authClient = window.supabase.createClient(this.url, this.key, {
          auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: true },
        });
        var self = this;
        var sess = await this.authClient.auth.getSession();
        var session = sess && sess.data ? sess.data.session : null;
        this.setUser(session ? session.user : null, session ? session.access_token : '');
        if (typeof window !== 'undefined' && hasAuthParams(window.location.href)) {
          try { window.history.replaceState(null, '', cleanAuthUrl(window.location.href)); } catch (e) {}
        }
        this.authClient.auth.onAuthStateChange(function (event, s) {
          var u = s ? s.user : null;
          self.setUser(u, s ? s.access_token : '');
          if (event === 'SIGNED_IN' && u && self.onSignIn) self.onSignIn(u);
          if (event === 'SIGNED_OUT' && self.onSignOut) self.onSignOut();
        });
        this.authReady = true;
        return { signedIn: !!this.user };
      } catch (e) {
        this.authReady = false;
        this.authError = 'init_failed';
        return { signedIn: false };
      }
    },

    // Email magic link. No password to remember; the link signs the
    // user in on this device. The redirect is pinned to the live app
    // (see APP_URL) so the link never lands on localhost.
    sendMagicLink: async function (email) {
      var addr = String(email || '').trim();
      if (!isValidEmail(addr)) return { ok: false, error: 'invalid_email' };
      if (!this.configured) return { ok: false, error: 'not_configured' };
      if (!this.authClient) return { ok: false, error: 'library_missing' };
      try {
        var res = await this.authClient.auth.signInWithOtp({
          email: addr,
          options: { emailRedirectTo: APP_URL },
        });
        if (res.error) return { ok: false, error: 'send_failed' };
        return { ok: true };
      } catch (e) {
        return { ok: false, error: 'unreachable' };
      }
    },

    // Is the Google provider switched on for this project? Probes the
    // authorize endpoint with a real PKCE challenge (no sign-in is
    // started, nothing is sent anywhere). GoTrue redirects to
    // accounts.google.com when the provider is on (fetch reports an
    // opaqueredirect); when it is off it answers 400. Anything else
    // is inconclusive — the button stays hidden rather than dead-end.
    probeGoogle: async function () {
      if (!this.configured) return false;
      try {
        var verifier = pkceVerifier();
        var digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(verifier));
        var challenge = base64url(new Uint8Array(digest));
        var ctrl = new AbortController();
        var timer = setTimeout(function () { ctrl.abort(); }, 6000);
        var r;
        try {
          r = await fetch(this.url + '/auth/v1/authorize?provider=google'
            + '&redirect_to=' + encodeURIComponent(APP_URL)
            + '&code_challenge=' + encodeURIComponent(challenge)
            + '&code_challenge_method=S256',
            { headers: { apikey: this.key }, redirect: 'manual', signal: ctrl.signal });
        } finally { clearTimeout(timer); }
        if (r.type === 'opaqueredirect') { this.googleAvailable = true; return true; }
        if (r.status === 400) { this.googleAvailable = false; return false; }
        this.googleAvailable = null;
        return false;
      } catch (e) {
        this.googleAvailable = null;
        return false;
      }
    },

    signInWithGoogle: async function () {
      if (!this.configured) return { ok: false, error: 'not_configured' };
      if (!this.authClient) return { ok: false, error: 'library_missing' };
      try {
        var res = await this.authClient.auth.signInWithOAuth({
          provider: 'google',
          options: { redirectTo: APP_URL },
        });
        if (res.error) return { ok: false, error: 'oauth_failed' };
        return { ok: true }; // browser is redirecting to Google
      } catch (e) {
        return { ok: false, error: 'unreachable' };
      }
    },

    signOut: async function () {
      if (this.authClient) {
        try { await this.authClient.auth.signOut(); } catch (e) {}
      }
      this.setUser(null, '');
      return { ok: true };
    },

    // First sign-in on this browser: stamp this account onto the
    // browser's unsigned cloud rows and clear their device_id, so
    // they become account-only (the "adopt" RLS policy allows exactly
    // this update). Local ads are unaffected; the next cloud list
    // shows them under the account.
    adoptDeviceRows: async function () {
      if (!this.configured || !this.user) return { ok: false, error: 'not_signed_in' };
      try {
        var r = await fetch(this.rest('/admaker_ads?device_id=eq.'
          + encodeURIComponent(this.deviceId) + '&user_id=is.null'), {
          method: 'PATCH',
          headers: this.headers({ 'Content-Type': 'application/json', Prefer: 'return=representation' }),
          body: JSON.stringify({ user_id: this.user.id, device_id: null }),
        });
        if (!r.ok) return { ok: false, error: 'adopt_' + r.status };
        var rows = await r.json();
        return { ok: true, adopted: Array.isArray(rows) ? rows.length : 0 };
      } catch (e) {
        return { ok: false, error: 'unreachable' };
      }
    },

    /* One list call: the app merges these rows into My ads.
       Signed in: the account's rows (any device). Not signed in:
       this browser's device rows only. RLS enforces both either way;
       the filter just asks for the right set. */
    listAds: async function () {
      if (!this.configured) return { ok: false, error: 'not_configured' };
      try {
        var query = this.user
          ? '/admaker_ads?select=id,design,image_path,user_id,created_at,updated_at&user_id=eq.'
            + encodeURIComponent(this.user.id) + '&order=created_at.desc'
          : '/admaker_ads?select=id,design,image_path,created_at,updated_at&device_id=eq.'
            + encodeURIComponent(this.deviceId) + '&order=created_at.desc';
        var r = await fetch(this.rest(query), { headers: this.headers() });
        if (!r.ok) {
          var body = {};
          try { body = await r.json(); } catch (e) {}
          if (r.status === 404 && body.code === 'PGRST205') {
            this.status = 'setup';
            return { ok: false, error: 'setup_needed' };
          }
          this.status = 'error';
          this.lastError = 'list_' + r.status;
          return { ok: false, error: 'list_' + r.status };
        }
        var rows = await r.json();
        this.status = 'on';
        return { ok: true, rows: rows };
      } catch (e) {
        this.status = 'error';
        this.lastError = 'unreachable';
        return { ok: false, error: 'unreachable' };
      }
    },

    /* Save (insert or update) one ad. ad = { id, cloudId?, design,
       cloudImagePath? }; dataUrl is the full image (or null for a
       gradient-only ad). Returns { ok, cloudId, imagePath }. */
    saveAd: async function (ad, dataUrl) {
      if (!this.configured) return { ok: false, error: 'not_configured' };
      try {
        var imagePath = ad.cloudImagePath || null;
        if (dataUrl) {
          var ext = extFromDataUrl(dataUrl);
          // Account ads live under <user-id>/, unsigned ones under
          // <device-id>/ — the bucket policies allow either prefix.
          // Re-saving an adopted ad re-uploads its image under the
          // account prefix; the old device-path file is left behind
          // (harmless, private) and the row points at the new one.
          imagePath = storagePath(ownerPrefix(this.user, this.deviceId), ad.id, ext);
          var blob = await (await fetch(dataUrl)).blob();
          var up = await fetch(
            this.url + '/storage/v1/object/admaker-images/' + imagePath,
            {
              method: 'POST',
              headers: this.headers({ 'Content-Type': mimeFromDataUrl(dataUrl), 'x-upsert': 'true' }),
              body: blob,
            });
          if (!up.ok) return { ok: false, error: 'upload_' + up.status };
        }
        var row = {
          device_id: this.deviceId,
          user_id: this.user ? this.user.id : null,
          design: ad.design,
          image_path: imagePath,
          updated_at: new Date().toISOString(),
        };
        var self = this;
        var writeRow = function () {
          if (ad.cloudId) {
            return fetch(self.rest('/admaker_ads?id=eq.' + encodeURIComponent(ad.cloudId)), {
              method: 'PATCH',
              headers: self.headers({ 'Content-Type': 'application/json', Prefer: 'return=representation' }),
              body: JSON.stringify(row),
            });
          }
          return fetch(self.rest('/admaker_ads'), {
            method: 'POST',
            headers: self.headers({ 'Content-Type': 'application/json', Prefer: 'return=representation' }),
            body: JSON.stringify(row),
          });
        };
        var res = await writeRow();
        if (!res.ok && (res.status === 401 || res.status === 403) && this.user) {
          // The row may still be device-owned because the adopt-on-
          // sign-in failed (network) — adopt now and retry once.
          // Without this, editing a pre-sign-in ad would silently
          // lose its cloud backup.
          await this.adoptDeviceRows();
          res = await writeRow();
        }
        if (!res.ok) return { ok: false, error: 'save_' + res.status };
        var saved = await res.json();
        var savedRow = Array.isArray(saved) ? saved[0] : saved;
        return { ok: true, cloudId: savedRow && savedRow.id, imagePath: imagePath };
      } catch (e) {
        return { ok: false, error: 'unreachable' };
      }
    },

    deleteAd: async function (cloudId, imagePath) {
      if (!this.configured || !cloudId) return { ok: false, error: 'not_configured' };
      try {
        await fetch(this.rest('/admaker_ads?id=eq.' + encodeURIComponent(cloudId)), {
          method: 'DELETE', headers: this.headers(),
        });
        if (imagePath) {
          await fetch(this.url + '/storage/v1/object/admaker-images', {
            method: 'DELETE',
            headers: this.headers({ 'Content-Type': 'application/json' }),
            body: JSON.stringify({ prefixes: [imagePath] }),
          }).catch(function () {});
        }
        return { ok: true };
      } catch (e) {
        return { ok: false, error: 'unreachable' };
      }
    },

    /* Time-limited URL for a private-bucket image (1 hour). */
    signedUrl: async function (imagePath) {
      if (!this.configured || !imagePath) return { ok: false, error: 'not_configured' };
      try {
        var r = await fetch(
          this.url + '/storage/v1/object/sign/admaker-images/' + imagePath,
          {
            method: 'POST',
            headers: this.headers({ 'Content-Type': 'application/json' }),
            body: JSON.stringify({ expiresIn: 3600 }),
          });
        if (!r.ok) return { ok: false, error: 'sign_' + r.status };
        var data = await r.json();
        return { ok: true, url: this.url + '/storage/v1' + data.signedURL };
      } catch (e) {
        return { ok: false, error: 'unreachable' };
      }
    },

    /* Cross-device sync without sign-in: this browser shows a code,
       the other browser enters it and adopts this device id. */
    createSyncCode: async function () {
      if (!this.configured) return { ok: false, error: 'not_configured' };
      try {
        var code = makeCode();
        var r = await fetch(this.rest('/admaker_sync_codes'), {
          method: 'POST',
          headers: this.headers({ 'Content-Type': 'application/json', Prefer: 'return=representation' }),
          body: JSON.stringify({
            code: code,
            device_id: this.deviceId,
            expires_at: new Date(Date.now() + SYNC_CODE_TTL_MS).toISOString(),
          }),
        });
        if (!r.ok) return { ok: false, error: 'code_' + r.status };
        return { ok: true, code: code, expiresIn: SYNC_CODE_TTL_MS / 1000 };
      } catch (e) {
        return { ok: false, error: 'unreachable' };
      }
    },

    redeemSyncCode: async function (rawCode) {
      if (!this.configured) return { ok: false, error: 'not_configured' };
      var code = String(rawCode || '').trim().toUpperCase();
      if (!code) return { ok: false, error: 'empty' };
      try {
        var r = await fetch(
          this.rest('/admaker_sync_codes?select=device_id,used_at,expires_at&code=eq.' + encodeURIComponent(code)),
          { headers: this.headers() });
        if (!r.ok) return { ok: false, error: 'lookup_' + r.status };
        var rows = await r.json();
        var row = rows && rows[0];
        if (!row) return { ok: false, error: 'not_found' };
        if (row.used_at) return { ok: false, error: 'already_used' };
        if (new Date(row.expires_at).getTime() < Date.now()) return { ok: false, error: 'expired' };
        var mark = await fetch(this.rest('/admaker_sync_codes?code=eq.' + encodeURIComponent(code)), {
          method: 'PATCH',
          headers: this.headers({ 'Content-Type': 'application/json' }),
          body: JSON.stringify({ used_at: new Date().toISOString() }),
        });
        if (!mark.ok) return { ok: false, error: 'mark_' + mark.status };
        await this.setDeviceId(row.device_id);
        return { ok: true, deviceId: row.device_id };
      } catch (e) {
        return { ok: false, error: 'unreachable' };
      }
    },
  };

  AdCloud.Pure = Pure;
  if (typeof window !== 'undefined') window.AdCloud = AdCloud;
  if (typeof module !== 'undefined' && module.exports) module.exports = { AdCloud: AdCloud, Pure: Pure };
})();
