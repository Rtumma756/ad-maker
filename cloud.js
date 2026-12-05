/* AdMaker cloud store — Supabase (same project as Accounting & Payroll).
   Zero deps, fetch only. No sign-in: each browser has a random device
   id, sent as the `x-device-id` header; the RLS policies in
   supabase/admaker-schema.sql only allow rows/objects whose device_id
   matches that header. Device-id scoping keeps browsers separate, but
   it is NOT real auth — true per-user privacy needs Supabase Auth
   (the documented next step). The device id is a random unguessable
   UUID; the publishable key alone opens nothing without it.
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

  var Pure = { makeCode: makeCode, storagePath: storagePath, isSeedId: isSeedId, extFromDataUrl: extFromDataUrl, mimeFromDataUrl: mimeFromDataUrl };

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
        Authorization: 'Bearer ' + this.key,
        'x-device-id': this.deviceId,
      };
      if (extra) for (var k in extra) h[k] = extra[k];
      return h;
    },

    rest: function (path) { return this.url + '/rest/v1' + path; },

    /* One list call: the app merges these rows into My ads. */
    listAds: async function () {
      if (!this.configured) return { ok: false, error: 'not_configured' };
      try {
        var r = await fetch(
          this.rest('/admaker_ads?select=id,design,image_path,created_at,updated_at&device_id=eq.'
            + encodeURIComponent(this.deviceId) + '&order=created_at.desc'),
          { headers: this.headers() });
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
          imagePath = storagePath(this.deviceId, ad.id, ext);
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
          design: ad.design,
          image_path: imagePath,
          updated_at: new Date().toISOString(),
        };
        var res;
        if (ad.cloudId) {
          res = await fetch(this.rest('/admaker_ads?id=eq.' + encodeURIComponent(ad.cloudId)), {
            method: 'PATCH',
            headers: this.headers({ 'Content-Type': 'application/json', Prefer: 'return=representation' }),
            body: JSON.stringify(row),
          });
        } else {
          res = await fetch(this.rest('/admaker_ads'), {
            method: 'POST',
            headers: this.headers({ 'Content-Type': 'application/json', Prefer: 'return=representation' }),
            body: JSON.stringify(row),
          });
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
