/* Make my ad — v1. Static, free, no sign-in.
   Browser storage first (localStorage admaker-v1 + IndexedDB images/audio),
   with an optional cloud backup of "My ads" in Supabase (see cloud.js).
   The cloud is best-effort: every save/delete also works locally when
   the cloud is missing, unreachable, or not set up yet. */
(function () {
  'use strict';
  const L = window.AdLib;
  const $ = (s, r) => (r || document).querySelector(s);
  const $$ = (s, r) => Array.from((r || document).querySelectorAll(s));
  const LS_KEY = 'admaker-v1';
  const DB_NAME = 'admaker-db';

  /* ---------------- IndexedDB (images + audio) ---------------- */
  function idb() {
    return new Promise((resolve, reject) => {
      const req = indexedDB.open(DB_NAME, 1);
      req.onupgradeneeded = () => {
        req.result.createObjectStore('images');
        req.result.createObjectStore('audio');
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
    });
  }
  async function idbPut(store, key, value) {
    const db = await idb();
    return new Promise((resolve, reject) => {
      const tx = db.transaction(store, 'readwrite');
      tx.objectStore(store).put(value, key);
      tx.oncomplete = () => { db.close(); resolve(); };
      tx.onerror = () => reject(tx.error);
    });
  }
  async function idbGet(store, key) {
    const db = await idb();
    return new Promise((resolve, reject) => {
      const req = db.transaction(store, 'readonly').objectStore(store).get(key);
      req.onsuccess = () => { db.close(); resolve(req.result); };
      req.onerror = () => reject(req.error);
    });
  }
  async function idbDel(store, key) {
    const db = await idb();
    return new Promise((resolve, reject) => {
      const tx = db.transaction(store, 'readwrite');
      tx.objectStore(store).delete(key);
      tx.oncomplete = () => { db.close(); resolve(); };
      tx.onerror = () => reject(tx.error);
    });
  }
  async function idbClear(store) {
    const db = await idb();
    return new Promise((resolve, reject) => {
      const tx = db.transaction(store, 'readwrite');
      tx.objectStore(store).clear();
      tx.oncomplete = () => { db.close(); resolve(); };
      tx.onerror = () => reject(tx.error);
    });
  }

  /* ---------------- state ---------------- */
  let state = { ads: [], draft: null, editingId: null, step: 1, view: 'home' };
  let imageCache = new Map(); // imageKey -> HTMLImageElement
  let audioCache = new Map(); // takeId -> { blob, url, duration, name }
  let takes = []; // voiceover takes: { id, duration, name, createdAt }
  let imageHistory = []; // AI-generated images: { key, prompt, style, createdAt, thumb }
  let restoredDraft = false; // a draft was waiting from a previous session
  let lastExport = null; // { blob, filename, kind } for Share / Copy image
  let zoomLevel = 'fit'; // shared preview zoom for steps 2 + 3
  let hist = L.historyNew(JSON.stringify(L.blankDesign()));

  function loadState() {
    try {
      const raw = localStorage.getItem(LS_KEY);
      if (raw) {
        const p = JSON.parse(raw);
        state.ads = p.ads || []; state.draft = p.draft || null;
        imageHistory = (p.imageHistory || []).slice(0, 5);
        restoredDraft = !!p.draft && JSON.stringify(p.draft) !== JSON.stringify(L.blankDesign());
      }
    } catch (e) { /* storage unavailable — run in memory */ }
    if (!state.draft) state.draft = L.blankDesign();
    // Backfill new draft fields for drafts saved before this round.
    state.draft = { ...L.blankDesign(), ...state.draft };
    // Undo/redo history survives a reload too: restore the stored chain,
    // or start a fresh one from the restored draft.
    try {
      const raw = localStorage.getItem(LS_KEY);
      const p = raw ? JSON.parse(raw) : null;
      hist = L.historyRestore(p && p.history, JSON.stringify(state.draft));
    } catch (e) { hist = L.historyNew(JSON.stringify(state.draft)); }
    // The stored history can lag the draft by one debounced push (the
    // typing timer fires after the last save, and a reload inside the
    // 800ms window skips it entirely) — so if the restored present is
    // not the draft, push the draft on top. Without this the first Undo
    // after a reload jumps past the last pre-reload edit straight to the
    // seed. historyPush is a no-op when the two already match, so redo
    // state after an undo is preserved.
    hist = L.historyPush(hist, JSON.stringify(state.draft));
    saveState();
  }
  function saveState() {
    try { localStorage.setItem(LS_KEY, JSON.stringify({ ads: state.ads, draft: state.draft, imageHistory, history: L.historySerialize(hist) })); } catch (e) { /* ignore */ }
    updateDraftSaved();
  }
  // Draft changed by a discrete action: record it for undo/redo, persist,
  // and stamp the "draft saved" note.
  function draftChanged() {
    restoredDraft = false; // the user is editing now — the restored note has served its purpose
    clearTimeout(draftSaveTimer); // a pending typing push must not land after this one
    hist = L.historyPush(hist, JSON.stringify(state.draft));
    saveState();
    updateUndoRedo();
  }
  let draftSaveTimer = null;
  // Text input: push one history entry after the user pauses typing.
  function draftChangedSoon() {
    saveState();
    clearTimeout(draftSaveTimer);
    // The push MUST be persisted too: the old code only saved before the
    // timer fired, so the stored history lagged one push behind the live
    // one and a reload restored a chain whose present was the previous
    // edit — the first Undo then skipped the last edit and hit the seed.
    draftSaveTimer = setTimeout(() => { hist = L.historyPush(hist, JSON.stringify(state.draft)); saveState(); updateUndoRedo(); }, 800);
  }
  function updateDraftSaved() {
    const el = $('#draft-saved');
    if (!el) return;
    // The restored note stays until the user edits — background saves
    // (ads list, filename) must not overwrite it.
    if (restoredDraft) { el.textContent = 'Draft restored from your last session.'; return; }
    el.textContent = 'Draft saved · ' + new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
  }
  function updateUndoRedo() {
    const u = $('#btn-undo'), r = $('#btn-redo');
    if (u) u.disabled = !hist.past.length;
    if (r) r.disabled = !hist.future.length;
  }
  function applyHistory(next) {
    hist = next;
    clearTimeout(draftSaveTimer); // a pending typing push must not land after an undo/redo
    state.draft = JSON.parse(hist.present);
    saveState(); updateUndoRedo();
    renderStep1(); renderPickers(); renderPreview();
    // The text fields must show the restored draft too — without this the
    // headline box kept the undone text while the draft had reverted.
    if (state.step === 2) syncEditor();
    if (state.step === 3) syncFinal();
    clearExportStatus();
  }
  function seedAds() {
    const mk = (format, template, brand) => {
      const d = L.applyTemplate(L.blankDesign(), template);
      d.format = format; d.brand = brand;
      return d;
    };
    const now = Date.now();
    state.ads = [
      { id: 'seed-1', design: mk('image-square', 'sale', 'Northview Studio'), createdAt: now - 86400000, thumb: null },
      { id: 'seed-2', design: mk('poster', 'event', 'Maple Grove Hall'), createdAt: now - 43200000, thumb: null },
      { id: 'seed-3', design: mk('video-15', 'launch', 'Northview Studio'), createdAt: now - 3600000, thumb: null },
    ];
    saveState();
  }

  /* ---------------- canvas renderer ---------------- */
  // Text fitting lives in lib.js (L.fitLines / L.wrapLines) so the node
  // regression suite can pin it — the old local copy had a
  // `while (size >= 18)` loop that never ran for a 17px subtext start size,
  // so subtext silently vanished from every preview canvas.
  function drawPattern(ctx, pattern, W, H) {
    if (pattern === 'none') return;
    ctx.save();
    ctx.globalAlpha = 0.14; ctx.fillStyle = '#ffffff';
    const s = Math.max(24, Math.round(W / 18));
    if (pattern === 'dots') {
      for (let y = s; y < H; y += s * 2) for (let x = s; x < W; x += s * 2) { ctx.beginPath(); ctx.arc(x, y, s / 5, 0, 7); ctx.fill(); }
    } else if (pattern === 'stripes') {
      for (let x = -H; x < W; x += s * 2) { ctx.beginPath(); ctx.moveTo(x, 0); ctx.lineTo(x + s, 0); ctx.lineTo(x + s - H, H); ctx.lineTo(x - H, H); ctx.closePath(); ctx.fill(); }
    } else if (pattern === 'diagonal') {
      ctx.strokeStyle = '#ffffff'; ctx.lineWidth = Math.max(3, s / 8);
      for (let x = -H; x < W + H; x += s) { ctx.beginPath(); ctx.moveTo(x, 0); ctx.lineTo(x + H, H); ctx.stroke(); }
    } else if (pattern === 'grid') {
      ctx.strokeStyle = '#ffffff'; ctx.lineWidth = 1;
      for (let x = 0; x <= W; x += s) { ctx.beginPath(); ctx.moveTo(x, 0); ctx.lineTo(x, H); ctx.stroke(); }
      for (let y = 0; y <= H; y += s) { ctx.beginPath(); ctx.moveTo(0, y); ctx.lineTo(W, y); ctx.stroke(); }
    }
    ctx.restore();
  }
  // Draw the ad onto ctx at W x H. t = seconds into the video (ignored for stills).
  // progress 0..1 = how far the video animation has run; for stills pass 1.
  function drawAd(ctx, design, W, H, progress, imgEl) {
    const f = L.getFormat(design.format);
    const g = L.getGradient(design.gradient);
    const font = L.getFont(design.font);
    const zones = L.layoutZones(design.format, design.layout);
    const video = f.kind === 'video';
    const animType = design.animType || 'rise';
    const kb = video ? L.kenBurnsAt(progress, animType) : { scale: 1, dx: 0, dy: 0 };
    // Light gradients (amber worst of all) need a soft shadow or white text
    // washes out — the shadow is computed from the gradient, not guessed.
    const shadow = L.textShadowFor(design, !!imgEl);
    const applyShadow = (ctx2) => {
      if (!shadow) return;
      ctx2.shadowColor = shadow.color;
      ctx2.shadowBlur = Math.round(H * shadow.blur);
      ctx2.shadowOffsetY = Math.round(H * 0.004);
    };

    // background
    ctx.save();
    ctx.clearRect(0, 0, W, H);
    if (imgEl) {
      const iw = imgEl.naturalWidth, ih = imgEl.naturalHeight;
      const s = Math.max(W / iw, H / ih) * kb.scale;
      const dw = iw * s, dh = ih * s;
      const dx = (W - dw) / 2 + kb.dx * W, dy = (H - dh) / 2 + kb.dy * H;
      ctx.drawImage(imgEl, dx, dy, dw, dh);
      ctx.fillStyle = 'rgba(0,0,0,0.35)'; ctx.fillRect(0, 0, W, H);
    } else {
      const grad = ctx.createLinearGradient(0, 0, W, H);
      grad.addColorStop(0, g.c1); grad.addColorStop(1, g.c2);
      ctx.fillStyle = grad; ctx.fillRect(0, 0, W, H);
      drawPattern(ctx, design.pattern, W, H);
    }
    ctx.restore();

    const kf = video ? L.videoKeyframes(f.seconds, { speed: design.animSpeed || 1, entrance: design.animEntrance || 'normal' }) : null;
    const a = (from, to) => { // element opacity from animation progress
      if (!video) return 1;
      if (progress <= from) return 0;
      if (progress >= to) return 1;
      return L.easeOutCubic((progress - from) / (to - from));
    };
    const slide = (from, to) => { // upward slide offset (px) while fading in — 'rise' only
      if (!video || !L.animSlides(animType)) return 0;
      const p = a(from, to);
      return (1 - p) * H * 0.04;
    };

    ctx.textAlign = 'center'; ctx.textBaseline = 'alphabetic';
    const maxW = zones.headline.w * W;

    // brand
    ctx.save();
    ctx.globalAlpha = 0.95;
    ctx.fillStyle = design.textColor;
    ctx.font = `700 ${Math.round(H * 0.028)}px ${font.family}`;
    applyShadow(ctx);
    ctx.fillText(String(design.brand || '').toUpperCase(), zones.brand.x * W, zones.brand.y * H + H * 0.028);
    ctx.restore();

    // headline
    const hSize = Math.round(H * (f.h >= f.w ? 0.085 : 0.11));
    const h = L.fitLines(ctx, design.headline, maxW, 3, hSize, font);
    ctx.save();
    ctx.globalAlpha = a(kf ? kf.headlineIn : 0, kf ? kf.headlineDone : 1);
    ctx.fillStyle = design.textColor;
    ctx.font = `${font.weight} ${h.size}px ${font.family}`;
    applyShadow(ctx);
    const hBaseY = zones.headline.y * H + h.size;
    const hStartY = hBaseY + slide(kf ? kf.headlineIn : 0, kf ? kf.headlineDone : 1);
    h.lines.forEach((ln, i) => ctx.fillText(ln, zones.headline.x * W, hStartY + i * h.size * 1.12));
    ctx.restore();
    // Bottom of the headline block (baseline of its last line + descender).
    const hBottom = hBaseY + (h.lines.length - 1) * h.size * 1.12 + h.size * 0.35;

    // subtext — placed below the headline block, never overlapping it, and
    // shrunk if needed so it stays above the CTA pill. (A long headline
    // wraps to 3 lines and its last line used to sit on top of the subtext.)
    const ctaTop = zones.cta.y * H;
    let s = L.fitLines(ctx, design.sub, maxW, 3, Math.round(H * 0.032), { family: font.family });
    const subBottom = (startY, fitted) => startY + (fitted.lines.length - 1) * fitted.size * 1.3 + fitted.size * 0.35;
    let sStartY = Math.max(zones.sub.y * H + s.size, hBottom + H * 0.025);
    while (s.lines.length && s.size > 10 && subBottom(sStartY, s) > ctaTop - H * 0.015) {
      s = L.fitLines(ctx, design.sub, maxW, 3, s.size - 2, { family: font.family });
      sStartY = Math.max(zones.sub.y * H + s.size, hBottom + H * 0.025);
    }
    ctx.save();
    ctx.globalAlpha = a(kf ? kf.subIn : 0, kf ? kf.subDone : 1);
    ctx.fillStyle = design.textColor;
    ctx.font = `500 ${s.size}px ${font.family}`;
    applyShadow(ctx);
    const sDrawY = sStartY + slide(kf ? kf.subIn : 0, kf ? kf.subDone : 1);
    s.lines.forEach((ln, i) => ctx.fillText(ln, zones.sub.x * W, sDrawY + i * s.size * 1.3));
    ctx.restore();

    // CTA pill
    if (design.cta && design.cta.trim()) {
      ctx.save();
      ctx.globalAlpha = a(kf ? kf.ctaIn : 0, kf ? kf.ctaDone : 1);
      const cSize = Math.round(H * 0.034);
      ctx.font = `800 ${cSize}px ${font.family}`;
      const tw = ctx.measureText(design.cta).width;
      const bw = tw + H * 0.09, bh = cSize * 2.1;
      const bx = zones.cta.x * W - bw / 2;
      const by = zones.cta.y * H + slide(kf ? kf.ctaIn : 0, kf ? kf.ctaDone : 1);
      ctx.fillStyle = design.accentColor === '#ffffff' ? '#ffffff' : design.accentColor;
      roundRect(ctx, bx, by, bw, bh, bh / 2); ctx.fill();
      ctx.fillStyle = g.c1;
      ctx.fillText(design.cta, zones.cta.x * W, by + bh / 2 + cSize * 0.36);
      ctx.restore();
    }
  }
  function roundRect(ctx, x, y, w, h, r) {
    ctx.beginPath();
    ctx.moveTo(x + r, y); ctx.arcTo(x + w, y, x + w, y + h, r); ctx.arcTo(x + w, y + h, x, y + h, r);
    ctx.arcTo(x, y + h, x, y, r); ctx.arcTo(x, y, x + w, y, r); ctx.closePath();
  }
  function canvasForFormat(canvas, formatId) {
    const f = L.getFormat(formatId);
    const long = 540;
    if (f.h >= f.w) { canvas.width = Math.round(long * f.w / f.h); canvas.height = long; }
    else { canvas.width = long; canvas.height = Math.round(long * f.h / f.w); }
    return { w: canvas.width, h: canvas.height };
  }
  async function getUploadImage(design) {
    if (!design.imageKey) return null;
    if (imageCache.has(design.imageKey)) return imageCache.get(design.imageKey);
    const dataUrl = await idbGet('images', design.imageKey);
    if (!dataUrl) return null;
    const img = new Image();
    await new Promise((res, rej) => { img.onload = res; img.onerror = rej; img.src = dataUrl; });
    imageCache.set(design.imageKey, img);
    return img;
  }
  async function renderInto(canvas, design, progress) {
    const { w, h } = canvasForFormat(canvas, design.format);
    const ctx = canvas.getContext('2d');
    const img = await getUploadImage(design);
    drawAd(ctx, design, w, h, progress == null ? 1 : progress, img);
    return { w, h };
  }
  async function renderThumb(design) {
    const c = document.createElement('canvas');
    const { w } = canvasForFormat(c, design.format);
    const ctx = c.getContext('2d');
    const img = await getUploadImage(design);
    drawAd(ctx, design, w, c.height, 1, img);
    return c.toDataURL('image/jpeg', 0.7);
  }

  /* ---------------- navigation ---------------- */
  const views = { home: $('#view-home'), builder: $('#view-builder') };
  function showView(name) {
    state.view = name;
    Object.entries(views).forEach(([k, el]) => el.classList.toggle('active', k === name));
    if (name === 'home') { stopVideo(); renderAdsList(); drawHowto(); renderStartButton(); }
    window.scrollTo(0, 0);
  }
  // The export status line ("Saved … PNG.", "Saved to My ads.") describes
  // the action just taken on the CURRENT draft — it must never linger
  // across steps or drafts, or a fresh draft looks already saved.
  function clearExportStatus() {
    const s = $('#export-status');
    if (s) s.textContent = '';
  }
  function gotoStep(n) {
    clearExportStatus();
    state.step = n;
    $$('.step-dot').forEach((b) => b.classList.toggle('active', +b.dataset.step === n));
    $$('.step-pane').forEach((p) => p.classList.toggle('active', p.id === 'step-' + n));
    // Step 1's highlight is rendered DOM, not live state: any draft swap
    // (Edit, Start fresh, undo) must re-render it when step 1 is shown.
    // gotoStep(1) is the single choke point — without this, editing a
    // Poster ad from a Square draft left Square + Sale lit on step 1
    // until a reload re-rendered it.
    if (n === 1) renderStep1();
    if (n === 2) syncEditor();
    if (n === 3) syncFinal();
    window.scrollTo(0, 0);
  }
  // Unified pointer swipe between builder steps (touch + mouse).
  // Listeners live on `document`, not on #view-builder: the app is a
  // centred 480px column, and a drag that starts outside it (e.g. a
  // full-window drag in a desktop browser) never reached the old container
  // listener — headless repros on the canvas itself all passed, so the
  // live-browser failure was the too-narrow target. Drags starting on a
  // form control (input/textarea/select) never navigate, so typing and
  // picking dates still work; a swipe starting on a card or button does.
  // A drag-end click is suppressed by POSITION only: the click is ignored
  // when it lands >30px from where the drag started (L.isDragEndClick).
  // A real tap's click lands within a few px of its pointerdown, so taps
  // — including the tap right after a swipe — always pass.
  let swipe = null; // { x0, y0, pointerId, moved, endedAt }
  function isFormControl(el) {
    return !!el && (el.tagName === 'INPUT' || el.tagName === 'TEXTAREA' || el.tagName === 'SELECT' || el.isContentEditable);
  }
  document.addEventListener('pointerdown', (e) => {
    if (e.button !== undefined && e.button !== 0) return; // primary button only
    if (isFormControl(e.target)) { swipe = null; return; }
    swipe = { x0: e.clientX, y0: e.clientY, pointerId: e.pointerId, moved: false, endedAt: 0 };
  });
  document.addEventListener('pointermove', (e) => {
    if (!swipe || e.pointerId !== swipe.pointerId) return;
    const dx = e.clientX - swipe.x0, dy = e.clientY - swipe.y0;
    if (Math.abs(dx) > 12 && Math.abs(dx) > Math.abs(dy)) {
      swipe.moved = true;
      document.body.classList.add('swiping'); // no text selection mid-drag
    }
  });
  function endSwipe(e, cancelled) {
    if (!swipe || e.pointerId !== swipe.pointerId) return;
    const dx = e.clientX - swipe.x0, dy = e.clientY - swipe.y0;
    document.body.classList.remove('swiping');
    if (!cancelled && swipe.moved) {
      const dir = L.swipeDirection(dx, dy);
      if (dir) {
        swipe.endedAt = Date.now();
        // A left drag advances to the next step, so the step delta is the
        // opposite of the drag direction (-1 = left drag -> +1 step).
        swipeSteps(-dir);
        // Keep the record briefly so the drag-end click can be filtered,
        // then drop it — a later tap must never be eaten by a stale swipe.
        // Capture the record: an older timer must never null a NEW swipe
        // that started while it was pending (that silently killed the drag
        // after a touch swipe, when the next mouse drag was still running).
        const rec = swipe;
        setTimeout(() => { if (swipe === rec) swipe = null; }, 600);
        return;
      }
    }
    swipe = null;
  }
  document.addEventListener('pointerup', (e) => endSwipe(e, false));
  document.addEventListener('pointercancel', (e) => endSwipe(e, true));
  document.addEventListener('click', (e) => {
    if (swipe && swipe.endedAt && L.isDragEndClick(swipe.x0, swipe.y0, e.clientX, e.clientY)) {
      e.preventDefault(); e.stopPropagation(); swipe = null;
    }
  }, true);
  function swipeSteps(dir) {
    if (state.view !== 'builder') return;
    gotoStep(Math.min(3, Math.max(1, state.step + dir)));
  }
  $$('.step-dot').forEach((b) => b.addEventListener('click', () => gotoStep(+b.dataset.step)));
  $$('[data-goto]').forEach((b) => b.addEventListener('click', () => gotoStep(+b.dataset.goto)));
  $$('[data-nav="home"]').forEach((b) => b.addEventListener('click', () => showView('home')));
  $('#btn-my-ads').addEventListener('click', () => showView('home'));
  // A saved draft is resumed, not discarded: after a reload the home
  // button says "Continue your ad →" and opens the builder with the
  // restored draft (headline, style, prompt, format, undo history all
  // intact). "Start fresh" is the explicit way to a blank ad — the old
  // code blanked the draft on every Start click, so a reload silently
  // lost the whole ad.
  function renderStartButton() {
    const start = $('#btn-start'), fresh = $('#btn-start-fresh');
    if (!start || !fresh) return;
    if (restoredDraft) {
      start.textContent = 'Continue your ad →';
      fresh.hidden = false;
    } else {
      start.textContent = 'Start a new ad →';
      fresh.hidden = true;
    }
  }
  function startFreshAd() {
    state.editingId = null; state.draft = L.blankDesign(); voiceScriptKey = null;
    restoredDraft = false;
    hist = L.historyNew(JSON.stringify(state.draft)); updateUndoRedo();
    // Step 1's highlight is rendered DOM, not live state: gotoStep(1)
    // only syncs the step 2/3 editors, so without this the old format
    // ("Video · 15s") stayed lit until a reload re-rendered step 1.
    saveState(); renderStartButton(); renderStep1(); showView('builder'); gotoStep(1);
  }
  $('#btn-start').addEventListener('click', () => {
    if (restoredDraft) {
      // Resume the saved draft exactly as it was.
      state.editingId = null; voiceScriptKey = null;
      updateUndoRedo();
      showView('builder'); gotoStep(1);
      return;
    }
    startFreshAd();
  });
  $('#btn-start-fresh').addEventListener('click', startFreshAd);

  /* ---------------- step 1: format + template ---------------- */
  function renderStep1() {
    const d = state.draft;
    // Platform presets are shortcuts to the six real formats. The selected
    // preset is the stored preset id — NOT the format: TikTok and YouTube
    // Shorts both map to video-15, so a format match lit both ✓ at once.
    // A direct format pick clears the preset (no preset is "the" one).
    $('#preset-row').innerHTML = L.PLATFORM_PRESETS.map((p) =>
      `<button type="button" class="chip ${d.preset === p.id ? 'selected' : ''}" data-preset="${p.id}" aria-pressed="${d.preset === p.id}" title="${p.note}">${p.name}</button>`).join('');
    $$('#preset-row .chip').forEach((b) => b.addEventListener('click', () => {
      const p = L.getPlatformPreset(b.dataset.preset);
      if (!p) return;
      state.draft.preset = p.id; state.draft.format = p.format;
      draftChanged(); renderStep1(); renderPreview(); clearExportStatus();
    }));
    $('#format-grid').innerHTML = L.FORMATS.map((f) => {
      const portrait = f.h >= f.w;
      const shapeW = portrait ? 34 : 64, shapeH = portrait ? 54 : 30;
      return `<button type="button" class="format-card ${d.format === f.id ? 'selected' : ''}" data-format="${f.id}" aria-pressed="${d.format === f.id}" aria-label="${f.label}, ${f.w} by ${f.h}${f.seconds ? ', ' + f.seconds + ' seconds video' : ''}">
        <span class="f-shape" style="width:${shapeW}px;height:${shapeH}px"></span>
        <span class="f-name">${f.label}</span>
        <span class="f-size">${f.w} × ${f.h}${f.seconds ? ' · ' + f.seconds + 's' : ''}</span>
      </button>`;
    }).join('');
    $('#template-grid').innerHTML = L.TEMPLATES.map((t) => {
      const g = L.getGradient(t.gradient);
      return `<button type="button" class="template-card ${d.template === t.id ? 'selected' : ''}" data-template="${t.id}" aria-pressed="${d.template === t.id}" aria-label="Template ${t.name}" style="background:${g.css}">${t.name}</button>`;
    }).join('');
    $$('#format-grid .format-card').forEach((b) => b.addEventListener('click', () => {
      state.draft.preset = null; // picked directly, not via a preset
      state.draft.format = b.dataset.format; draftChanged(); renderStep1(); renderPreview(); clearExportStatus();
    }));
    $$('#template-grid .template-card').forEach((b) => b.addEventListener('click', () => {
      state.draft = L.applyTemplate(state.draft, b.dataset.template); draftChanged(); renderStep1(); renderPreview(); clearExportStatus();
    }));
  }

  /* ---------------- undo / redo + preview zoom ---------------- */
  $('#btn-undo').addEventListener('click', () => { applyHistory(L.historyUndo(hist)); });
  $('#btn-redo').addEventListener('click', () => { applyHistory(L.historyRedo(hist)); });
  document.addEventListener('keydown', (e) => {
    if (!(e.ctrlKey || e.metaKey) || e.key.toLowerCase() !== 'z') return;
    if (isFormControl(e.target)) return; // native undo inside text fields
    e.preventDefault();
    applyHistory(e.shiftKey ? L.historyRedo(hist) : L.historyUndo(hist));
  });
  function renderZoomChips() {
    for (const rowId of ['#zoom-row-2', '#zoom-row-3']) {
      const row = $(rowId);
      if (!row) continue;
      row.innerHTML = L.ZOOM_LEVELS.map((z) =>
        `<button type="button" class="chip ${zoomLevel === z.id ? 'selected' : ''}" data-zoom="${z.id}" aria-pressed="${zoomLevel === z.id}">${z.name}</button>`).join('');
      $$('.chip', row).forEach((b) => b.addEventListener('click', () => { setZoom(b.dataset.zoom); }));
    }
    applyZoom();
  }
  function setZoom(z) {
    zoomLevel = L.getZoom(z).id;
    renderZoomChips();
  }
  function applyZoom() {
    for (const wrapId of ['#preview-wrap-2', '#preview-wrap-3']) {
      const w = $(wrapId);
      if (!w) continue;
      w.classList.remove('zoom-fit', 'zoom-50', 'zoom-75', 'zoom-100');
      w.classList.add('zoom-' + zoomLevel);
    }
  }

  /* ---------------- step 2: editor ---------------- */
  const TEXT_COLORS = ['#ffffff', '#111111', '#ffd200', '#ff5e62', '#38ef7d', '#7b2ff7'];
  function renderPickers() {
    const d = state.draft;
    $('#bg-swatches').innerHTML = L.GRADIENTS.map((g) =>
      `<button type="button" class="swatch ${d.gradient === g.id && !d.imageKey ? 'selected' : ''}" data-gradient="${g.id}" style="background:${g.css}" aria-label="Background ${g.name}" aria-pressed="${d.gradient === g.id && !d.imageKey}"></button>`).join('')
      + `<button type="button" class="swatch ${d.imageKey ? 'selected' : ''}" data-bg="photo" aria-label="Use uploaded photo" aria-pressed="${!!d.imageKey}" style="background:repeating-linear-gradient(45deg,#888 0 6px,#555 6px 12px)">📷</button>`;
    $('#pattern-row').innerHTML = L.PATTERNS.map((p) =>
      `<button type="button" class="chip ${d.pattern === p.id ? 'selected' : ''}" data-pattern="${p.id}" aria-pressed="${d.pattern === p.id}">${p.name}</button>`).join('');
    $('#text-colors').innerHTML = TEXT_COLORS.map((c) =>
      `<button type="button" class="swatch text-swatch ${d.textColor === c ? 'selected' : ''}" data-textcolor="${c}" style="background:${c}" aria-label="Text colour ${c}" aria-pressed="${d.textColor === c}"></button>`).join('');
    $('#font-row').innerHTML = L.FONTS.map((f) =>
      `<button type="button" class="chip ${d.font === f.id ? 'selected' : ''}" data-font="${f.id}" aria-pressed="${d.font === f.id}">${f.name}</button>`).join('');
    $('#layout-row').innerHTML = L.LAYOUTS.map((l) =>
      `<button type="button" class="chip ${d.layout === l.id ? 'selected' : ''}" data-layout="${l.id}" aria-pressed="${d.layout === l.id}">${l.name}</button>`).join('');
    $$('#bg-swatches .swatch').forEach((b) => b.addEventListener('click', () => {
      if (b.dataset.bg === 'photo') { if (state.draft.imageKey) { draftChanged(); renderPickers(); renderPreview(); } return; }
      state.draft.gradient = b.dataset.gradient; state.draft.imageKey = null;
      draftChanged(); renderPickers(); renderPreview();
    }));
    $$('#pattern-row .chip').forEach((b) => b.addEventListener('click', () => { state.draft.pattern = b.dataset.pattern; draftChanged(); renderPickers(); renderPreview(); }));
    $$('#text-colors .swatch').forEach((b) => b.addEventListener('click', () => { state.draft.textColor = b.dataset.textcolor; state.draft.accentColor = b.dataset.textcolor; draftChanged(); renderPickers(); renderPreview(); }));
    $$('#font-row .chip').forEach((b) => b.addEventListener('click', () => { state.draft.font = b.dataset.font; draftChanged(); renderPickers(); renderPreview(); }));
    $$('#layout-row .chip').forEach((b) => b.addEventListener('click', () => { state.draft.layout = b.dataset.layout; draftChanged(); renderPickers(); renderPreview(); }));
  }
  function renderAnimChips() {
    const d = state.draft;
    $('#anim-type-row').innerHTML = L.ANIMATION_TYPES.map((a) =>
      `<button type="button" class="chip ${d.animType === a.id ? 'selected' : ''}" data-anim="${a.id}" aria-pressed="${d.animType === a.id}">${a.name}</button>`).join('');
    $('#anim-speed-row').innerHTML = L.ANIMATION_SPEEDS.map((s) =>
      `<button type="button" class="chip ${d.animSpeed === s ? 'selected' : ''}" data-speed="${s}" aria-pressed="${d.animSpeed === s}">${s}×</button>`).join('');
    $('#anim-entrance-row').innerHTML = L.ANIMATION_ENTRANCES.map((e) =>
      `<button type="button" class="chip ${d.animEntrance === e.id ? 'selected' : ''}" data-entrance="${e.id}" aria-pressed="${d.animEntrance === e.id}">${e.name}</button>`).join('');
    $$('#anim-type-row .chip').forEach((b) => b.addEventListener('click', () => { state.draft.animType = b.dataset.anim; draftChanged(); renderAnimChips(); renderPreview(); }));
    $$('#anim-speed-row .chip').forEach((b) => b.addEventListener('click', () => { state.draft.animSpeed = +b.dataset.speed; draftChanged(); renderAnimChips(); renderPreview(); }));
    $$('#anim-entrance-row .chip').forEach((b) => b.addEventListener('click', () => { state.draft.animEntrance = b.dataset.entrance; draftChanged(); renderAnimChips(); renderPreview(); }));
  }
  function describeAd(d) {
    const f = L.getFormat(d.format);
    return `Ad preview, ${f.label}: “${d.headline || ''}” — ${d.sub || ''} Button: ${d.cta || ''}.`;
  }
  function syncEditor() {
    const d = state.draft;
    $('#f-headline').value = d.headline || '';
    $('#f-sub').value = d.sub || '';
    $('#f-cta').value = d.cta || '';
    $('#f-brand').value = d.brand || '';
    $('#f-prompt').value = d.imagePrompt || '';
    $('#upload-note').textContent = d.imageKey ? 'Photo attached — pick a gradient above to switch back.' : '';
    // Video motion controls only make sense for video formats.
    $('#anim-group').hidden = !L.isVideoFormat(d.format);
    renderStyleChips();
    renderPickers();
    renderAnimChips();
    renderZoomChips();
    renderPreview();
  }
  function bindField(id, key) {
    $(id).addEventListener('input', (e) => {
      state.draft[key] = e.target.value; draftChangedSoon(); renderPreview(); showProblems();
    });
  }
  bindField('#f-headline', 'headline');
  bindField('#f-sub', 'sub');
  bindField('#f-cta', 'cta');
  bindField('#f-brand', 'brand');
  function showProblems() {
    const p = L.validateDesign(state.draft);
    $('#design-problems').textContent = p.join(' · ');
  }
  async function renderPreview() {
    const d = state.draft;
    const f = L.getFormat(d.format);
    await renderInto($('#preview-canvas'), d, 1);
    $('#preview-size-label').textContent = `${f.w} × ${f.h} · ${f.label.replace(/^[A-Za-z]+ · /, '')}`;
    $('#preview-canvas').setAttribute('aria-label', describeAd(d));
    showProblems();
  }
  $('#f-upload').addEventListener('change', async (e) => {
    const file = e.target.files && e.target.files[0];
    if (!file) return;
    try {
      const dataUrl = await downscaleImage(file, 1600);
      const key = 'img-' + Date.now();
      await idbPut('images', key, dataUrl);
      imageCache.delete(key);
      state.draft.imageKey = key; draftChanged();
      $('#upload-note').textContent = 'Photo attached.';
      renderPickers(); renderPreview();
    } catch (err) {
      $('#upload-note').textContent = 'Could not read that photo — try a different one.';
    }
    e.target.value = '';
  });
  /* ---------------- AI: prompt-to-image, copy, voice ---------------- */
  // All model calls go through the server-side /api routes — keys never
  // reach the browser. Any failure falls back gracefully to templates/upload.
  // The image style lives IN the draft (state.draft.imageStyle): the old
  // module-level variable was never persisted, so a reload silently reset
  // Premium back to Photo.
  function renderStyleChips() {
    const cur = state.draft.imageStyle || 'photo';
    $('#style-row').innerHTML = L.IMAGE_STYLES.map((s) =>
      `<button type="button" class="chip ${cur === s.id ? 'selected' : ''}" data-style="${s.id}" aria-pressed="${cur === s.id}">${s.name}</button>`).join('');
    $$('#style-row .chip').forEach((b) => b.addEventListener('click', () => {
      state.draft.imageStyle = b.dataset.style; draftChanged(); renderStyleChips();
    }));
  }
  // The "Imagine it" prompt is draft state too — typed words must survive
  // a reload exactly like the headline does.
  $('#f-prompt').addEventListener('input', (e) => {
    state.draft.imagePrompt = e.target.value; draftChangedSoon();
  });
  // Safari (iPhone/Mac) records real MP4; Chrome does not. The check runs
  // live so the button only ever appears where it can work.
  function mp4MimeSupported() {
    try { return L.pickMp4Mime((m) => MediaRecorder.isTypeSupported(m)); } catch (e) { return null; }
  }
  async function apiPost(path, body, timeoutMs) {
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), timeoutMs || 30000);
    try {
      const r = await fetch(path, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body), signal: ctrl.signal });
      return r;
    } finally { clearTimeout(timer); }
  }
  function aiErrorText(status, kind) {
    if (status === 503) return kind === 'image' ? 'AI image isn’t set up yet — use a template or upload a photo.'
      : kind === 'copy' ? 'AI copy isn’t set up yet — your own words work fine.'
      : 'AI voice isn’t set up yet — record your own voice below.';
    if (status === 429) return 'The model is busy right now — try again in a minute.';
    return kind === 'image' ? 'Couldn’t generate that image — try a different description, or use a template.'
      : kind === 'copy' ? 'Couldn’t suggest copy right now — try again in a moment.'
      : 'Couldn’t make that voice — try again, or record your own below.';
  }
  // Image history: the last 5 AI images, kept so a good one is never lost
  // when you regenerate. Entries live in localStorage (thumbs are small
  // JPEGs); the full image lives in IndexedDB under the same key.
  function renderHistory() {
    const box = $('#image-history');
    if (!imageHistory.length) { box.hidden = true; return; }
    box.hidden = false;
    $('#image-history-row').innerHTML = imageHistory.map((h) =>
      `<button type="button" class="history-thumb ${state.draft.imageKey === h.key ? 'current' : ''}" data-hist="${h.key}" aria-label="Use generated image from ${new Date(h.createdAt).toLocaleTimeString()}">
        <img src="${h.thumb || ''}" alt="" style="width:100%;height:100%;object-fit:cover;border-radius:8px">
      </button>`).join('');
    $$('#image-history-row .history-thumb').forEach((b) => b.addEventListener('click', () => {
      state.draft.imageKey = b.dataset.hist; draftChanged();
      renderPickers(); renderPreview(); renderHistory();
      $('#ai-image-status').textContent = 'Using that generated image — your words stay as they are.';
    }));
  }
  async function makeThumb(dataUrl) {
    try {
      const img = new Image();
      await new Promise((res, rej) => { img.onload = res; img.onerror = rej; img.src = dataUrl; });
      const c = document.createElement('canvas');
      const s = Math.min(1, 96 / Math.max(img.naturalWidth, img.naturalHeight));
      c.width = Math.max(1, Math.round(img.naturalWidth * s));
      c.height = Math.max(1, Math.round(img.naturalHeight * s));
      c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
      return c.toDataURL('image/jpeg', 0.7);
    } catch (e) { return ''; }
  }
  async function generateImage(isRegen) {
    const prompt = ($('#f-prompt').value || '').trim();
    const status = $('#ai-image-status');
    const btn = $('#btn-gen-image');
    const retry = $('#btn-retry-image');
    const prog = $('#ai-image-progress');
    if (!prompt) { status.textContent = 'Describe the picture first — a few words is enough.'; return; }
    btn.disabled = true;
    retry.hidden = true;
    prog.hidden = false;
    const t0 = Date.now();
    // Honest progress: the model gives no progress events, so the bar shows
    // elapsed time against the ~25s a free-tier call usually takes.
    const tick = setInterval(() => {
      const el = (Date.now() - t0) / 1000;
      $('#ai-image-bar').style.width = Math.min(100, (el / 25) * 100).toFixed(0) + '%';
      $('#ai-image-elapsed').textContent = `Working… ${Math.floor(el)}s`;
    }, 500);
    const stopProgress = () => { clearInterval(tick); prog.hidden = true; $('#ai-image-bar').style.width = '0%'; };
    const fail = (httpStatus) => {
      stopProgress();
      // The words are never touched by a failed generation — regenerate
      // keeps the current copy, and the retry button is right there.
      status.textContent = aiErrorText(httpStatus, 'image')
        + (httpStatus === 429 ? ' The free tier is busy — it usually clears in a minute.' : '')
        + ' Your words are unchanged — try again, or use a template.';
      retry.hidden = false;
      btn.disabled = false;
    };
    // One automatic retry: free-tier functions can time out on a slow first call.
    for (let attempt = 0; attempt < 2; attempt++) {
      try {
        const r = await apiPost('/api/generate-image', { prompt, style: state.draft.imageStyle || 'photo', aspect: L.aspectForFormat(state.draft.format) }, 55000);
        if (r.ok) {
          const data = await r.json();
          if (!data.image) throw new Error('no image');
          const key = 'img-ai-' + Date.now();
          await idbPut('images', key, data.image);
          imageCache.delete(key);
          state.draft.imageKey = key;
          imageHistory.unshift({ key, prompt, style: state.draft.imageStyle || 'photo', createdAt: Date.now(), thumb: await makeThumb(data.image) });
          imageHistory = imageHistory.slice(0, 5);
          draftChanged();
          stopProgress();
          $('#btn-regen-image').hidden = false;
          status.textContent = 'AI image ready — it’s your background now. Tap Regenerate for another take, or pick an earlier one below.';
          renderPickers(); renderPreview(); renderHistory();
          btn.disabled = false;
          return;
        }
        fail(r.status);
        return;
      } catch (e) {
        if (attempt === 0) { status.textContent = 'Still working… trying once more.'; continue; }
        fail(0);
      }
    }
    btn.disabled = false;
  }
  $('#btn-gen-image').addEventListener('click', () => generateImage(false));
  $('#btn-regen-image').addEventListener('click', () => generateImage(true));
  $('#btn-retry-image').addEventListener('click', () => generateImage(true));

  async function suggestCopy() {
    const status = $('#ai-copy-status');
    const btn = $('#btn-ai-copy');
    btn.disabled = true;
    status.textContent = 'Writing options…';
    try {
      const r = await apiPost('/api/generate-copy', {
        business: state.draft.brand || 'a local business',
        format: L.getFormat(state.draft.format).label,
        template: state.draft.template,
      }, 30000);
      if (!r.ok) { status.textContent = aiErrorText(r.status, 'copy'); return; }
      const data = await r.json();
      const opts = data.options || [];
      if (!opts.length) { status.textContent = aiErrorText(0, 'copy'); return; }
      status.textContent = 'Tap one to use it:';
      $('#copy-options').innerHTML = opts.map((o, i) =>
        `<button type="button" class="copy-option" data-copy="${i}">
          <strong>${escapeHtml(o.headline)}</strong><span>${escapeHtml(o.sub)}</span><em>${escapeHtml(o.cta)}</em>
        </button>`).join('');
      $$('#copy-options .copy-option').forEach((b) => b.addEventListener('click', () => {
        const o = opts[+b.dataset.copy];
        state.draft.headline = o.headline; state.draft.sub = o.sub; state.draft.cta = o.cta;
        // Atomic history: this MUST push a history entry. The old code
        // only saved, so Undo stepped back past the applied copy AND the
        // format change, and Redo restored the format without the headline.
        draftChanged(); syncEditor();
        status.textContent = 'Applied — tweak it as you like.';
      }));
    } catch (e) {
      status.textContent = aiErrorText(0, 'copy');
    } finally { btn.disabled = false; }
  }
  $('#btn-ai-copy').addEventListener('click', suggestCopy);

  // The voiceover script is derived from the CURRENT ad's headline + sub.
  // It re-derives whenever the ad, format or template changes (tracked by
  // the derivation key) — never another ad's text. A manual edit to the
  // script is kept until the ad itself changes again.
  let voiceScriptKey = null;
  function syncVoiceScript() {
    const el = $('#f-voice-script');
    const key = L.voiceScriptKey(state.editingId, state.draft);
    if (key !== voiceScriptKey) {
      el.value = L.buildVoiceScript(state.draft);
      voiceScriptKey = key;
    }
    // The placeholder is the same derived script: when the box is empty
    // (user cleared it), the hint must show the CURRENT ad's copy — the
    // hardcoded Sale line used to sit under a launch ad forever.
    el.placeholder = L.buildVoiceScript(state.draft) || 'A short line, in your own words.';
    $('#voice-count').textContent = `${el.value.length} / 200`;
  }
  $('#f-voice-script').addEventListener('input', () => {
    $('#voice-count').textContent = `${$('#f-voice-script').value.length} / 200`;
  });
  async function generateVoice() {
    const text = ($('#f-voice-script').value || '').trim();
    const status = $('#ai-voice-status');
    const btn = $('#btn-gen-voice');
    if (!text) { status.textContent = 'Write the voiceover script first.'; return; }
    if (text.length > 200) { status.textContent = 'Keep the script under 200 characters — the AI voice reads short lines best.'; return; }
    btn.disabled = true;
    status.textContent = 'Recording the AI voice…';
    try {
      const r = await apiPost('/api/tts', { text, lang: 'en' }, 30000);
      if (!r.ok) { status.textContent = aiErrorText(r.status, 'voice'); return; }
      const blob = await r.blob();
      if (!blob.size) throw new Error('empty audio');
      const id = 'ai-take-' + Date.now();
      await idbPut('audio', id, blob);
      const url = URL.createObjectURL(blob);
      const name = 'AI voice · ' + text.slice(0, 28) + (text.length > 28 ? '…' : '');
      audioCache.set(id, { blob, url, duration: 0, name });
      takes.push({ id, duration: 0, name, createdAt: Date.now() });
      state.draft.voiceTakeId = id; draftChanged();
      status.textContent = 'AI voice ready and attached — play it below to hear it.';
      renderTakes();
    } catch (e) {
      status.textContent = aiErrorText(0, 'voice');
    } finally { btn.disabled = false; }
  }
  $('#btn-gen-voice').addEventListener('click', generateVoice);

  function downscaleImage(file, maxSide) {
    return new Promise((resolve, reject) => {
      const url = URL.createObjectURL(file);
      const img = new Image();
      img.onload = () => {
        const s = Math.min(1, maxSide / Math.max(img.naturalWidth, img.naturalHeight));
        const c = document.createElement('canvas');
        c.width = Math.max(1, Math.round(img.naturalWidth * s));
        c.height = Math.max(1, Math.round(img.naturalHeight * s));
        c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
        URL.revokeObjectURL(url);
        resolve(c.toDataURL('image/jpeg', 0.85));
      };
      img.onerror = () => { URL.revokeObjectURL(url); reject(new Error('bad image')); };
      img.src = url;
    });
  }

  /* ---------------- step 3: preview, video, audio, export ---------------- */
  let videoState = { playing: false, raf: 0, startAt: 0, elapsed: 0, audioEl: null, audioCtx: null, musicNodes: [] };
  function stopVideo() {
    videoState.playing = false;
    cancelAnimationFrame(videoState.raf);
    if (videoState.audioEl) { videoState.audioEl.pause(); videoState.audioEl = null; }
    if (videoState.musicEl) { videoState.musicEl.pause(); videoState.musicEl = null; }
    stopMusic();
    const b = $('#btn-play'); if (b) b.textContent = '▶ Play preview';
  }
  function stopMusic() {
    (videoState.musicNodes || []).forEach((n) => { try { n.stop(); } catch (e) {} try { n.disconnect(); } catch (e) {} });
    videoState.musicNodes = [];
    if (videoState.audioCtx) { videoState.audioCtx.close().catch(() => {}); videoState.audioCtx = null; }
  }
  // Built-in music bed: gentle chord pad (Am–F–C–G), Web Audio only, no files.
  function startMusic(ctx, dest, seconds) {
    const chords = [[220, 261.6, 329.6], [174.6, 220, 261.6], [261.6, 329.6, 392], [196, 246.9, 293.7]];
    const nodes = [];
    const barLen = 4;
    for (let t = 0; t < seconds; t += barLen) {
      const chord = chords[Math.floor(t / barLen) % chords.length];
      chord.forEach((freq) => {
        const o = ctx.createOscillator(); o.type = 'triangle'; o.frequency.value = freq;
        const g = ctx.createGain();
        g.gain.setValueAtTime(0, ctx.currentTime + t);
        g.gain.linearRampToValueAtTime(0.05, ctx.currentTime + t + 0.8);
        g.gain.setValueAtTime(0.05, ctx.currentTime + Math.min(t + barLen - 0.8, seconds));
        g.gain.linearRampToValueAtTime(0, ctx.currentTime + Math.min(t + barLen, seconds));
        o.connect(g); g.connect(dest);
        o.start(ctx.currentTime + t); o.stop(ctx.currentTime + Math.min(t + barLen, seconds));
        nodes.push(o);
      });
    }
    return nodes;
  }
  async function syncFinal() {
    const d = state.draft;
    const f = L.getFormat(d.format);
    stopVideo();
    await renderInto($('#final-canvas'), d, 1);
    $('#final-size-label').textContent = `${f.w} × ${f.h} · ${f.label.replace(/^[A-Za-z]+ · /, '')}${f.seconds ? ' · ' + f.seconds + 's video' : ''}`;
    $('#final-canvas').setAttribute('aria-label', describeAd(d));
    videoState.elapsed = 0;
    const isVideo = f.kind === 'video';
    $('#video-controls').hidden = !isVideo;
    $('#audio-section').hidden = !isVideo;
    $('#btn-export-video').hidden = !isVideo;
    // MP4: offered only where the browser can really record it (Safari).
    // Everywhere else the button stays hidden and a plain note says why —
    // a webm is never renamed to .mp4.
    const mp4 = isVideo ? mp4MimeSupported() : null;
    $('#btn-export-mp4').hidden = !isVideo || !mp4;
    const mp4Note = $('#mp4-note');
    if (isVideo && !mp4) {
      mp4Note.hidden = false;
      mp4Note.textContent = 'MP4 isn’t available in this browser — it records WebM instead, which plays everywhere this app does. MP4 works in Safari and recent Chrome.';
    } else {
      mp4Note.hidden = true;
    }
    $('#btn-export-png').hidden = isVideo;
    $('#video-time').textContent = `0:00 / ${L.formatClock(f.seconds)}`;
    $('#video-progress').style.width = '0%';
    $('#f-music').checked = !!d.music;
    // Audio mix sliders reflect the draft.
    $('#f-voice-vol').value = Math.round(L.clampVolume(d.voiceVol == null ? 1 : d.voiceVol) * 100);
    $('#f-music-vol').value = Math.round(L.clampVolume(d.musicVol == null ? 0.5 : d.musicVol) * 100);
    $('#f-voice-offset').value = d.voiceOffset || 0;
    $('#f-voice-trim').value = d.voiceTrim || 0;
    $('#voice-vol-label').textContent = $('#f-voice-vol').value + '%';
    $('#music-vol-label').textContent = $('#f-music-vol').value + '%';
    $('#voice-offset-label').textContent = (+$('#f-voice-offset').value).toFixed(1).replace(/\.0$/, '') + 's';
    $('#voice-trim-label').textContent = (+$('#f-voice-trim').value).toFixed(1).replace(/\.0$/, '') + 's';
    // File name: the user's custom name, or the auto name as a hint.
    const fnInput = $('#f-filename');
    fnInput.value = d.fileName || '';
    fnInput.placeholder = L.exportFileName(d, isVideo ? 'webm' : 'png');
    renderZoomChips();
    syncVoiceScript();
    renderTakes();
    updateShareButtons();
  }
  $('#f-filename').addEventListener('input', (e) => {
    state.draft.fileName = e.target.value; draftChangedSoon();
  });
  // Share / Copy image appear only when there is a real file to share and
  // the browser genuinely supports it — no fake share links.
  function updateShareButtons() {
    const shareBtn = $('#btn-share');
    const copyBtn = $('#btn-copy-image');
    const canShareFiles = !!(navigator.canShare && lastExport && lastExport.blob
      && navigator.canShare({ files: [new File([lastExport.blob], lastExport.filename, { type: lastExport.blob.type })] }));
    shareBtn.hidden = !canShareFiles;
    copyBtn.hidden = !(lastExport && lastExport.kind === 'image' && navigator.clipboard && window.ClipboardItem);
  }
  let toastTimer = null;
  function showToast(text) {
    const t = $('#export-toast');
    t.textContent = text;
    t.hidden = false;
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => { t.hidden = true; }, 6000);
  }
  $('#btn-share').addEventListener('click', async () => {
    if (!lastExport) return;
    try {
      const file = new File([lastExport.blob], lastExport.filename, { type: lastExport.blob.type });
      await navigator.share({ files: [file], title: 'My ad' });
    } catch (e) {
      if (e && e.name !== 'AbortError') showToast('Sharing didn’t work here — the download below still works.');
    }
  });
  $('#btn-copy-image').addEventListener('click', async () => {
    if (!lastExport || lastExport.kind !== 'image') return;
    try {
      await navigator.clipboard.write([new ClipboardItem({ 'image/png': lastExport.blob })]);
      showToast('Copied — paste it into any app.');
    } catch (e) {
      showToast('Copy isn’t supported in this browser — download works instead.');
    }
  });
  $('#f-music').addEventListener('change', (e) => { state.draft.music = e.target.checked; draftChanged(); });

  /* ---- audio mix: volumes, voice offset/trim, separate previews ---- */
  function bindMixSlider(id, labelId, key, fmt) {
    const el = $(id);
    el.addEventListener('input', () => {
      const v = +el.value;
      state.draft[key] = key === 'musicVol' || key === 'voiceVol' ? v / 100 : v;
      $(labelId).textContent = fmt(v);
      saveState();
    });
    el.addEventListener('change', () => draftChanged());
  }
  bindMixSlider('#f-voice-vol', '#voice-vol-label', 'voiceVol', (v) => v + '%');
  bindMixSlider('#f-music-vol', '#music-vol-label', 'musicVol', (v) => v + '%');
  bindMixSlider('#f-voice-offset', '#voice-offset-label', 'voiceOffset', (v) => (+v).toFixed(1).replace(/\.0$/, '') + 's');
  bindMixSlider('#f-voice-trim', '#voice-trim-label', 'voiceTrim', (v) => (+v).toFixed(1).replace(/\.0$/, '') + 's');
  let musicPreviewCtx = null;
  $('#btn-preview-voice').addEventListener('click', () => {
    const d = state.draft;
    const note = $('#audio-note');
    if (!d.voiceTakeId || !audioCache.has(d.voiceTakeId)) {
      note.textContent = 'No voiceover attached yet — record one or generate an AI voice, then attach it.';
      return;
    }
    const take = audioCache.get(d.voiceTakeId);
    const el = new Audio(take.url);
    el.volume = L.clampVolume(d.voiceVol == null ? 1 : d.voiceVol);
    el.currentTime = d.voiceTrim || 0;
    el.play().catch(() => {});
    note.textContent = 'Playing voice alone — ' + take.name;
  });
  $('#btn-preview-music').addEventListener('click', () => {
    const d = state.draft;
    if (musicPreviewCtx) {
      musicPreviewCtx.close().catch(() => {});
      musicPreviewCtx = null;
      $('#btn-preview-music').textContent = '▶ Hear music alone';
      return;
    }
    const ac = new (window.AudioContext || window.webkitAudioContext)();
    const mix = ac.createGain();
    mix.gain.value = L.clampVolume(d.musicVol == null ? 0.5 : d.musicVol);
    mix.connect(ac.destination);
    startMusic(ac, mix, 4);
    musicPreviewCtx = ac;
    $('#btn-preview-music').textContent = '⏹ Stop music preview';
    setTimeout(() => {
      if (musicPreviewCtx === ac) {
        ac.close().catch(() => {});
        musicPreviewCtx = null;
        $('#btn-preview-music').textContent = '▶ Hear music alone';
      }
    }, 4200);
  });

  $('#btn-play').addEventListener('click', async () => {
    const d = state.draft, f = L.getFormat(d.format);
    if (videoState.playing) { stopVideo(); renderInto($('#final-canvas'), d, 1); return; }
    videoState.playing = true;
    videoState.voiceStarted = false;
    $('#btn-play').textContent = '⏸ Pause';
    const canvas = $('#final-canvas');
    const ctx = canvas.getContext('2d');
    const img = await getUploadImage(d);
    const t0 = performance.now() - videoState.elapsed * 1000;
    // music bed, if on — through a gain node at the draft's music volume
    if (d.music) {
      const ac = new (window.AudioContext || window.webkitAudioContext)();
      const dest = ac.createMediaStreamDestination();
      const mix = ac.createGain();
      mix.gain.value = L.clampVolume(d.musicVol == null ? 0.5 : d.musicVol);
      mix.connect(dest);
      videoState.audioCtx = ac;
      videoState.musicNodes = startMusic(ac, mix, f.seconds);
      const el = new Audio(); el.srcObject = dest.stream; el.play().catch(() => {});
      videoState.musicEl = el;
    }
    const tick = () => {
      if (!videoState.playing) return;
      const el = (performance.now() - t0) / 1000;
      videoState.elapsed = el;
      const p = Math.min(1, el / f.seconds);
      drawAd(ctx, d, canvas.width, canvas.height, p, img);
      $('#video-progress').style.width = (p * 100).toFixed(1) + '%';
      $('#video-time').textContent = `${L.formatClock(el)} / ${L.formatClock(f.seconds)}`;
      // voiceover starts only once the video reaches its offset, at the
      // draft's volume, skipping the trimmed seconds.
      if (!videoState.voiceStarted && d.voiceTakeId && audioCache.has(d.voiceTakeId) && el >= (d.voiceOffset || 0)) {
        const take = audioCache.get(d.voiceTakeId);
        const ael = new Audio(take.url);
        ael.volume = L.clampVolume(d.voiceVol == null ? 1 : d.voiceVol);
        ael.currentTime = (d.voiceTrim || 0) + Math.max(0, el - (d.voiceOffset || 0));
        ael.play().catch(() => {});
        videoState.audioEl = ael;
        videoState.voiceStarted = true;
      }
      if (p >= 1) { stopVideo(); renderInto(canvas, d, 1); videoState.elapsed = 0; return; }
      videoState.raf = requestAnimationFrame(tick);
    };
    tick();
  });

  /* ---- voiceover: push-to-talk, one tap = one take, 2:00 cap ---- */
  let recorder = null, recStream = null, recChunks = [], recTimer = null, recStartedAt = 0;
  function pickAudioMime() {
    const cands = ['audio/webm;codecs=opus', 'audio/webm', 'audio/mp4', 'audio/ogg', ''];
    for (const c of cands) { try { if (!c || MediaRecorder.isTypeSupported(c)) return c; } catch (e) {} }
    return '';
  }
  function recordErrorText(err) {
    if (!err) return 'Could not start recording.';
    if (err.name === 'NotAllowedError' || err.name === 'SecurityError')
      return 'Microphone is blocked — allow mic access in your browser’s site settings, then try again.';
    if (err.name === 'NotFoundError' || err.name === 'OverconstrainedError')
      return 'No microphone found on this device.';
    return 'Could not start recording (' + (err.message || err.name) + ').';
  }
  $('#btn-record').addEventListener('click', async () => {
    const btn = $('#btn-record');
    if (recorder && recorder.state === 'recording') { recorder.stop(); return; }
    $('#record-error').textContent = '';
    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
      $('#record-error').textContent = 'This browser cannot record audio.';
      return;
    }
    try {
      // Prime the mic from this user gesture, then record.
      recStream = await navigator.mediaDevices.getUserMedia({ audio: true });
      recChunks = [];
      recorder = new MediaRecorder(recStream, { mimeType: pickAudioMime() });
      recorder.ondataavailable = (e) => { if (e.data && e.data.size) recChunks.push(e.data); };
      recorder.onstop = async () => {
        clearInterval(recTimer);
        $('#record-timer').hidden = true;
        btn.classList.remove('recording'); btn.textContent = '🎙️ Tap to record voiceover';
        recStream.getTracks().forEach((t) => t.stop());
        const blob = new Blob(recChunks, { type: recorder.mimeType || 'audio/webm' });
        const dur = Math.min(L.VOICE_MAX_SECONDS, Math.round((Date.now() - recStartedAt) / 1000));
        if (blob.size < 500) { $('#record-error').textContent = 'Nothing was recorded — try again and speak after tapping.'; return; }
        const id = 'take-' + Date.now();
        await idbPut('audio', id, blob);
        const url = URL.createObjectURL(blob);
        audioCache.set(id, { blob, url, duration: dur, name: 'Take ' + (takes.length + 1) + ' · ' + L.formatClock(dur) });
        takes.push({ id, duration: dur, name: audioCache.get(id).name, createdAt: Date.now() });
        renderTakes();
      };
      recorder.start(250);
      recStartedAt = Date.now();
      btn.classList.add('recording'); btn.textContent = '⏹ Tap to stop';
      const timerEl = $('#record-timer'); timerEl.hidden = false;
      recTimer = setInterval(() => {
        const el = (Date.now() - recStartedAt) / 1000;
        timerEl.textContent = `${L.formatClock(el)} / ${L.formatClock(L.VOICE_MAX_SECONDS)}`;
        if (L.voiceOverLimit(el)) recorder.stop();
      }, 250);
    } catch (err) {
      $('#record-error').textContent = recordErrorText(err);
    }
  });
  function renderTakes() {
    const d = state.draft;
    const list = $('#takes-list');
    if (!takes.length) { list.innerHTML = '<p class="muted small">No voiceover yet — record one above, then play it back before attaching.</p>'; return; }
    list.innerHTML = takes.map((t) => {
      const attached = d.voiceTakeId === t.id;
      return `<div class="take-row ${attached ? 'attached' : ''}" data-take="${t.id}">
        <span class="take-name">${t.name}${attached ? ' ✓ attached' : ''}</span>
        <button type="button" class="icon-btn" data-play="${t.id}">▶ Play</button>
        <button type="button" class="icon-btn" data-attach="${t.id}">${attached ? 'Attached' : 'Use in video'}</button>
        <button type="button" class="icon-btn danger" data-del-take="${t.id}">Delete</button>
      </div>`;
    }).join('');
    $$('#takes-list [data-play]').forEach((b) => b.addEventListener('click', () => {
      const take = audioCache.get(b.dataset.play);
      if (take) new Audio(take.url).play().catch(() => {});
    }));
    $$('#takes-list [data-attach]').forEach((b) => b.addEventListener('click', () => {
      state.draft.voiceTakeId = b.dataset.attach; draftChanged(); renderTakes();
    }));
    $$('#takes-list [data-del-take]').forEach((b) => b.addEventListener('click', async () => {
      const id = b.dataset.delTake;
      await idbDel('audio', id);
      audioCache.delete(id);
      takes = takes.filter((t) => t.id !== id);
      if (state.draft.voiceTakeId === id) { state.draft.voiceTakeId = null; draftChanged(); }
      renderTakes();
    }));
  }

  /* ---- export ---- */
  function downloadBlob(blob, filename) {
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url; a.download = filename; document.body.appendChild(a); a.click();
    setTimeout(() => { URL.revokeObjectURL(url); a.remove(); }, 4000);
  }
  function exportName(ext) {
    return L.exportFileNameCustom(state.draft, ext, state.draft.fileName);
  }
  function finishExport(blob, filename, kind, statusText) {
    lastExport = { blob, filename, kind };
    $('#export-status').textContent = statusText;
    showToast(`Saved ${filename} · ${L.formatBytes(blob.size)}`);
    updateShareButtons();
  }
  $('#btn-export-png').addEventListener('click', async () => {
    const d = state.draft, f = L.getFormat(d.format);
    const status = $('#export-status');
    status.textContent = 'Rendering PNG…';
    try {
      const c = document.createElement('canvas');
      c.width = f.w; c.height = f.h;
      const img = await getUploadImage(d);
      drawAd(c.getContext('2d'), d, f.w, f.h, 1, img);
      const blob = await new Promise((res) => c.toBlob(res, 'image/png'));
      const filename = exportName('png');
      downloadBlob(blob, filename);
      finishExport(blob, filename, 'image', `Saved ${f.w} × ${f.h} PNG.`);
    } catch (e) { status.textContent = 'PNG export failed — try again.'; }
  });
  // One exporter for both containers. MP4 is only ever called with a real
  // 'video/mp4' mime the browser reported as supported (Safari) — a webm
  // is never renamed to .mp4.
  async function exportVideo(mime, ext) {
    const d = state.draft, f = L.getFormat(d.format);
    const status = $('#export-status');
    const prog = $('#export-progress');
    const btns = [$('#btn-export-video'), $('#btn-export-mp4')];
    btns.forEach((b) => { if (b) b.disabled = true; });
    prog.hidden = false;
    status.textContent = 'Recording video… 0:00 / ' + L.formatClock(f.seconds);
    try {
      // Export at the format's real size on a dedicated canvas (not the preview).
      const canvas = document.createElement('canvas');
      canvas.width = f.w; canvas.height = f.h;
      const ctx = canvas.getContext('2d');
      const img = await getUploadImage(d);
      const stream = canvas.captureStream(30);
      // audio graph: voiceover and/or music bed, each through its own
      // gain node at the draft's volumes, into one destination
      let audioCtx = null, audioDest = null;
      const audioTracks = [];
      if (d.music || d.voiceTakeId) {
        audioCtx = new (window.AudioContext || window.webkitAudioContext)();
        audioDest = audioCtx.createMediaStreamDestination();
        if (d.music) {
          const musicGain = audioCtx.createGain();
          musicGain.gain.value = L.clampVolume(d.musicVol == null ? 0.5 : d.musicVol);
          musicGain.connect(audioDest);
          startMusic(audioCtx, musicGain, f.seconds);
        }
        if (d.voiceTakeId && audioCache.has(d.voiceTakeId)) {
          const take = audioCache.get(d.voiceTakeId);
          const buf = await audioCtx.decodeAudioData(await take.blob.arrayBuffer());
          const win = L.voicePlayWindow(buf.duration, d.voiceOffset || 0, d.voiceTrim || 0, f.seconds);
          if (win.playFor > 0) {
            const voiceGain = audioCtx.createGain();
            voiceGain.gain.value = L.clampVolume(d.voiceVol == null ? 1 : d.voiceVol);
            voiceGain.connect(audioDest);
            const src = audioCtx.createBufferSource(); src.buffer = buf; src.connect(voiceGain);
            src.start(win.startAt, win.skip, win.playFor);
          }
        }
        audioTracks.push(...audioDest.stream.getAudioTracks());
      }
      const recStream = new MediaStream([...stream.getVideoTracks(), ...audioTracks]);
      const rec = new MediaRecorder(recStream, mime ? { mimeType: mime } : undefined);
      const chunks = [];
      rec.ondataavailable = (e) => { if (e.data && e.data.size) chunks.push(e.data); };
      const done = new Promise((res) => { rec.onstop = res; });
      rec.start(250);
      const t0 = performance.now();
      await new Promise((resolve) => {
        const tick = () => {
          const el = (performance.now() - t0) / 1000;
          const p = Math.min(1, el / f.seconds);
          drawAd(ctx, d, canvas.width, canvas.height, p, img);
          const progState = L.exportProgress(el, f.seconds);
          $('#video-progress').style.width = progState.pct + '%';
          $('#export-bar').style.width = progState.pct + '%';
          $('#export-pct').textContent = progState.pct + '%';
          $('#export-eta').textContent = progState.remaining > 0 ? `About ${progState.remaining}s left` : 'Finishing…';
          $('#video-time').textContent = `${L.formatClock(el)} / ${L.formatClock(f.seconds)}`;
          status.textContent = `Recording video… ${L.formatClock(el)} / ${L.formatClock(f.seconds)}`;
          if (p >= 1) resolve(); else requestAnimationFrame(tick);
        };
        tick();
      });
      rec.stop();
      await done;
      if (audioCtx) await audioCtx.close().catch(() => {});
      const blob = new Blob(chunks, { type: rec.mimeType || (ext === 'mp4' ? 'video/mp4' : 'video/webm') });
      if (!blob.size) throw new Error('empty recording');
      const filename = exportName(ext);
      downloadBlob(blob, filename);
      prog.hidden = true;
      finishExport(blob, filename, 'video', `Saved video (${L.formatBytes(blob.size)}).`);
    } catch (e) {
      prog.hidden = true;
      status.textContent = 'Video export failed — try again (' + (e.message || 'unknown error') + ').';
    } finally { btns.forEach((b) => { if (b) b.disabled = false; }); }
  }
  $('#btn-export-video').addEventListener('click', () => {
    const mime = L.pickVideoMime(null, (m) => { try { return MediaRecorder.isTypeSupported(m); } catch (e) { return false; } });
    exportVideo(mime, 'webm');
  });
  $('#btn-export-mp4').addEventListener('click', () => exportVideo('video/mp4', 'mp4'));

  /* ---------------- cloud backup (Supabase, optional) ---------------- */
  // Device-id scoped, no sign-in. A sync code lets a second browser adopt
  // this browser's device id. See cloud.js + supabase/admaker-schema.sql.
  // The cloud never blocks the app: any failure here leaves the local
  // copy as the source of truth.
  var cloudSyncing = false;
  function setCloudStatus() {
    var el = $('#cloud-status');
    if (!el) return;
    var C = window.AdCloud;
    if (!C || !C.configured) { el.textContent = 'Saved on this device only.'; return; }
    if (C.status === 'setup') { el.textContent = 'Cloud backup: not set up yet — run the SQL in supabase/admaker-schema.sql.'; return; }
    if (C.status === 'error') { el.textContent = 'Cloud backup: unreachable right now — your ads are still saved on this device.'; return; }
    if (C.user && C.user.email) { el.textContent = 'Cloud backup: on — signed in as ' + C.user.email + ', your ads sync to your account on any device.'; return; }
    el.textContent = 'Cloud backup: on — your saved ads are stored in your cloud repo. Sign in below to tie them to your account.';
  }
  // Account area (My ads): signed-out shows the email magic-link form
  // + Google button when the provider is on; signed-in shows the email
  // + Sign out. The Google button is only ever shown after a live
  // probe says the provider answers — never a dead-end button.
  function renderAccount() {
    var C = window.AdCloud;
    var out = $('#account-signed-out');
    var inn = $('#account-signed-in');
    if (!out || !inn) return;
    var signedIn = !!(C && C.configured && C.user);
    out.hidden = signedIn;
    inn.hidden = !signedIn;
    if (signedIn) $('#account-email').textContent = C.user.email || '';
  }
  async function bindAccountUi() {
    var C = window.AdCloud;
    if (!C) return;
    var emailInput = $('#auth-email');
    var magicBtn = $('#btn-magic-link');
    var googleBtn = $('#btn-google');
    var note = $('#auth-note');
    var signOutBtn = $('#btn-sign-out');
    renderAccount();
    // Handlers attach regardless of cloud state — sendMagicLink itself
    // validates the email first, then reports not-configured, so the
    // buttons always answer in plain words instead of doing nothing.
    if (magicBtn) magicBtn.addEventListener('click', async function () {
      var res = await C.sendMagicLink(emailInput ? emailInput.value : '');
      if (!note) return;
      note.textContent = res.ok
        ? 'Check your email — a sign-in link is on its way to ' + (emailInput ? emailInput.value.trim() : '') + '. Tap it to sign in here.'
        : res.error === 'invalid_email' ? 'Enter a valid email address first.'
        : res.error === 'not_configured' ? 'Sign-in needs the cloud set up first — run the SQL in supabase/admaker-schema.sql.'
        : res.error === 'library_missing' ? 'Sign-in couldn’t load — check your connection and reload.'
        : 'Couldn’t send that link — try again in a moment.';
    });
    if (googleBtn) googleBtn.addEventListener('click', async function () {
      if (note) note.textContent = 'Opening Google sign-in…';
      var res = await C.signInWithGoogle();
      if (!res.ok && note) note.textContent = 'Google sign-in didn’t open — try the email link instead.';
    });
    if (signOutBtn) signOutBtn.addEventListener('click', async function () {
      await C.signOut();
      renderAccount();
      setCloudStatus();
      if (note) note.textContent = 'Signed out — your ads stay on this device.';
    });
    if (!C.configured) {
      if (note) note.textContent = 'Sign-in needs the cloud set up first — run the SQL in supabase/admaker-schema.sql.';
      return;
    }
    if (!C.authReady) {
      if (note) note.textContent = C.authError === 'library_missing'
        ? 'Sign-in couldn’t load — check your connection and reload. Your ads still save on this device.'
        : 'Sign-in isn’t available right now — your ads still save on this device.';
      return;
    }
    // Google: probe live, show the button only if the provider answers.
    C.probeGoogle().then(function (ok) {
      if (googleBtn) googleBtn.hidden = !ok;
      if (!ok && note && C.googleAvailable === false) {
        note.textContent = 'Google sign-in isn’t set up for this project yet — use the email link.';
      }
    });
  }
  async function initCloud() {
    var C = window.AdCloud;
    if (!C) { setCloudStatus(); return; }
    var init = await C.init();
    // Auth first: the session token decides which cloud rows listAds
    // returns, so restore it before the first sync.
    await C.initAuth();
    // Sign-in adopts this browser's unsigned cloud rows, then reloads.
    C.onSignIn = async function () {
      await C.adoptDeviceRows();
      await syncFromCloud();
      renderAccount();
      setCloudStatus();
    };
    C.onSignOut = async function () {
      renderAccount();
      setCloudStatus();
      await syncFromCloud();
    };
    await bindAccountUi();
    setCloudStatus();
    if (!init.configured) return;
    await syncFromCloud();
    setCloudStatus();
  }
  async function syncFromCloud() {
    var C = window.AdCloud;
    if (!C || !C.configured || cloudSyncing) return;
    cloudSyncing = true;
    try {
      var res = await C.listAds();
      if (!res.ok) return; // setup_needed / unreachable — local still works
      var byCloudId = {};
      state.ads.forEach(function (a) { if (a.cloudId) byCloudId[a.cloudId] = a; });
      for (var i = 0; i < res.rows.length; i++) {
        var row = res.rows[i];
        var existing = byCloudId[row.id];
        var design = JSON.parse(JSON.stringify(row.design || {}));
        var ad = existing || { id: 'cloud-' + row.id, cloudId: row.id, createdAt: new Date(row.created_at).getTime() || Date.now(), thumb: null };
        ad.cloudImagePath = row.image_path || null;
        if (row.image_path) {
          var s = await C.signedUrl(row.image_path);
          if (s.ok) {
            try {
              var blob = await (await fetch(s.url)).blob();
              var dataUrl = await new Promise(function (resolve) {
                var fr = new FileReader();
                fr.onload = function () { resolve(fr.result); };
                fr.onerror = function () { resolve(null); };
                fr.readAsDataURL(blob);
              });
              if (dataUrl) {
                var key = 'cloud-' + row.id;
                await idbPut('images', key, dataUrl);
                imageCache.delete(key);
                design.imageKey = key;
                ad.thumb = null; // re-rendered from the restored image
              }
            } catch (e) {}
          }
        }
        ad.design = design;
        if (!existing) state.ads.push(ad);
      }
      // Newest first, same order as the local list.
      state.ads.sort(function (a, b) { return (b.createdAt || 0) - (a.createdAt || 0); });
      saveState();
      renderAdsList();
      await migrateLocalAds();
    } finally {
      cloudSyncing = false;
    }
  }
  // One-time upload of local ads that were saved before the cloud was
  // on (or while it was unreachable). Seed demo ads are never uploaded.
  async function migrateLocalAds() {
    var C = window.AdCloud;
    if (!C || !C.configured) return;
    for (var i = 0; i < state.ads.length; i++) {
      var ad = state.ads[i];
      if (ad.cloudId || !ad.design || C.Pure.isSeedId(ad.id)) continue;
      var dataUrl = null;
      if (ad.design.imageKey) {
        try { dataUrl = await idbGet('images', ad.design.imageKey); } catch (e) { dataUrl = null; }
      }
      var res = await C.saveAd(ad, dataUrl);
      if (res.ok) {
        ad.cloudId = res.cloudId;
        ad.cloudImagePath = res.imagePath || ad.cloudImagePath || null;
      }
    }
    saveState();
  }
  function bindSyncUi() {
    var showBtn = $('#btn-sync-show');
    var enterBtn = $('#btn-sync-enter');
    var codeBtn = $('#btn-sync-code');
    var codeInput = $('#sync-code-input');
    var codeOut = $('#sync-code-out');
    if (!showBtn) return;
    showBtn.addEventListener('click', async function () {
      var C = window.AdCloud;
      if (!C || !C.configured) { codeOut.textContent = 'Cloud backup is not on yet.'; return; }
      codeOut.textContent = 'Making a code…';
      var res = await C.createSyncCode();
      codeOut.textContent = res.ok
        ? 'On your other device, open Ad Maker → My ads → Enter sync code, and type ' + res.code + ' (expires in 10 minutes).'
        : 'Couldn’t make a code right now — try again in a moment.';
    });
    enterBtn.addEventListener('click', function () {
      codeInput.hidden = !codeInput.hidden;
      codeBtn.hidden = codeInput.hidden;
      if (!codeInput.hidden) codeInput.focus();
    });
    codeBtn.addEventListener('click', async function () {
      var C = window.AdCloud;
      if (!C || !C.configured) { codeOut.textContent = 'Cloud backup is not on yet.'; return; }
      codeOut.textContent = 'Checking the code…';
      var res = await C.redeemSyncCode(codeInput.value);
      if (!res.ok) {
        codeOut.textContent = res.error === 'not_found' ? 'That code wasn’t found — check the letters and try again.'
          : res.error === 'already_used' ? 'That code was already used — make a fresh one on the other device.'
          : res.error === 'expired' ? 'That code expired — make a fresh one on the other device.'
          : 'Couldn’t use that code right now — try again in a moment.';
        return;
      }
      codeOut.textContent = 'Synced — loading your ads from the cloud…';
      await syncFromCloud();
      codeOut.textContent = 'Synced — your ads from the other device are now in My ads.';
      setCloudStatus();
    });
  }

  /* ---------------- my ads ---------------- */
  // renderAdsList is async (thumbnails) and is called from boot + showView —
  // a run token drops superseded runs so two overlapping renders can't
  // interleave and duplicate cards.
  let adsRenderToken = 0;
  async function renderAdsList() {
    const token = ++adsRenderToken;
    const list = $('#ads-list');
    $('#ads-count').textContent = String(state.ads.length);
    $('#my-ads-empty').style.display = state.ads.length ? 'none' : 'block';
    list.innerHTML = '';
    for (const ad of state.ads) {
      if (token !== adsRenderToken) return; // a newer render took over
      const f = L.getFormat(ad.design.format);
      if (!ad.thumb) { try { ad.thumb = await renderThumb(ad.design); } catch (e) { ad.thumb = ''; } }
      if (token !== adsRenderToken) return;
      const li = document.createElement('li');
      li.className = 'ad-card';
      li.innerHTML = `<img alt="" src="${ad.thumb || ''}">
        <div class="ad-meta"><div class="ad-name">${escapeHtml(ad.design.headline || 'Untitled ad')}</div>
        <div class="ad-sub">${f.label} · ${ad.design.template} · ${new Date(ad.createdAt).toLocaleDateString()}</div></div>
        <div class="ad-actions">
          <button type="button" class="icon-btn" data-edit="${ad.id}">Edit</button>
          <button type="button" class="icon-btn" data-dup="${ad.id}">Copy</button>
          <button type="button" class="icon-btn danger" data-del="${ad.id}">Delete</button>
        </div>`;
      list.appendChild(li);
    }
    saveState();
    $$('#ads-list [data-edit]').forEach((b) => b.addEventListener('click', () => {
      const ad = state.ads.find((a) => a.id === b.dataset.edit);
      if (!ad) return;
      state.draft = { ...L.blankDesign(), ...JSON.parse(JSON.stringify(ad.design)) };
      state.editingId = ad.id; saveState();
      restoredDraft = false;
      hist = L.historyNew(JSON.stringify(state.draft)); updateUndoRedo();
      showView('builder'); gotoStep(2);
    }));
    $$('#ads-list [data-dup]').forEach((b) => b.addEventListener('click', async () => {
      const ad = state.ads.find((a) => a.id === b.dataset.dup);
      if (!ad) return;
      const copy = JSON.parse(JSON.stringify(ad));
      copy.id = 'ad-' + Date.now(); copy.createdAt = Date.now(); copy.thumb = null;
      state.ads.unshift(copy); saveState(); renderAdsList();
    }));
    $$('#ads-list [data-del]').forEach((b) => b.addEventListener('click', () => {
      var removed = state.ads.find((a) => a.id === b.dataset.del);
      state.ads = state.ads.filter((a) => a.id !== b.dataset.del);
      saveState(); renderAdsList();
      // Cloud delete is best-effort; the local delete already happened.
      if (removed && removed.cloudId && window.AdCloud && window.AdCloud.configured) {
        window.AdCloud.deleteAd(removed.cloudId, removed.cloudImagePath).catch(function () {});
      }
    }));
  }
  function escapeHtml(s) {
    return String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  }
  $('#btn-save-ad').addEventListener('click', async () => {
    const d = JSON.parse(JSON.stringify(state.draft));
    let thumb = null;
    try { thumb = await renderThumb(d); } catch (e) {}
    let ad;
    if (state.editingId) {
      ad = state.ads.find((a) => a.id === state.editingId);
      if (ad) { ad.design = d; ad.thumb = thumb; }
      state.editingId = null;
    } else {
      ad = { id: 'ad-' + Date.now(), design: d, createdAt: Date.now(), thumb };
      state.ads.unshift(ad);
    }
    saveState();
    $('#export-status').textContent = 'Saved to My ads.';
    renderAdsList();
    // Cloud backup, best-effort: the local save above already succeeded.
    if (ad) {
      var C = window.AdCloud;
      if (C && C.configured && !C.Pure.isSeedId(ad.id)) {
        var dataUrl = null;
        if (d.imageKey) { try { dataUrl = await idbGet('images', d.imageKey); } catch (e) {} }
        var res = await C.saveAd(ad, dataUrl);
        if (res.ok) {
          ad.cloudId = res.cloudId;
          ad.cloudImagePath = res.imagePath || ad.cloudImagePath || null;
          saveState();
          $('#export-status').textContent = 'Saved to My ads — backed up to your cloud repo.';
        } else if (C.status === 'setup') {
          setCloudStatus();
        }
      }
    }
  });
  // Reset demo: two-tap inline confirm (no native confirm() — it gets auto-dismissed in embedded browsers).
  let resetArmed = null;
  $('#btn-reset-demo').addEventListener('click', async () => {
    const btn = $('#btn-reset-demo');
    if (!resetArmed) {
      resetArmed = setTimeout(() => { resetArmed = null; btn.classList.remove('armed'); btn.textContent = 'Reset demo'; }, 3000);
      btn.classList.add('armed'); btn.textContent = 'Tap again to reset';
      return;
    }
    clearTimeout(resetArmed); resetArmed = null;
    btn.classList.remove('armed'); btn.textContent = 'Reset demo';
    // Local reset only: the cloud repo and this browser's device id are
    // untouched, so a reset never deletes ads saved to the cloud.
    try { localStorage.removeItem(LS_KEY); } catch (e) {}
    await idbClear('images').catch(() => {});
    await idbClear('audio').catch(() => {});
    imageCache.clear(); audioCache.clear(); takes = [];
    imageHistory = [];
    state.ads = []; state.draft = L.blankDesign(); state.editingId = null;
    voiceScriptKey = null;
    restoredDraft = false;
    hist = L.historyNew(JSON.stringify(state.draft)); updateUndoRedo();
    clearExportStatus();
    seedAds();
    renderStep1(); renderAdsList(); drawHowto(); renderHistory(); renderStartButton();
  });

  /* ---------------- how-it-works strip ---------------- */
  let howtoRaf = 0;
  function drawHowto() {
    cancelAnimationFrame(howtoRaf);
    const canvas = $('#howto-canvas');
    if (!canvas || state.view !== 'home') return;
    const ctx = canvas.getContext('2d');
    const design = L.applyTemplate(L.blankDesign(), 'launch');
    design.format = 'video-30'; design.brand = 'Northview Studio';
    const t0 = performance.now();
    const loop = () => {
      if (state.view !== 'home') return;
      const p = ((performance.now() - t0) / 1000 % 15) / 15;
      drawAd(ctx, design, canvas.width, canvas.height, p, null);
      howtoRaf = requestAnimationFrame(loop);
    };
    loop();
  }

  /* ---------------- boot ---------------- */
  loadState();
  if (!state.ads.length) seedAds();
  renderStep1();
  renderAdsList();
  renderHistory();
  updateUndoRedo();
  updateDraftSaved();
  drawHowto();
  showView('home');
  bindSyncUi();
  initCloud(); // best-effort: local works fine when the cloud is off
})();
