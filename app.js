/* Make my ad — v1. Static, free, no sign-in, browser storage only.
   Audio blobs + uploaded photos live in IndexedDB (never localStorage). */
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

  function loadState() {
    try {
      const raw = localStorage.getItem(LS_KEY);
      if (raw) { const p = JSON.parse(raw); state.ads = p.ads || []; state.draft = p.draft || null; }
    } catch (e) { /* storage unavailable — run in memory */ }
    if (!state.draft) state.draft = L.blankDesign();
  }
  function saveState() {
    try { localStorage.setItem(LS_KEY, JSON.stringify({ ads: state.ads, draft: state.draft })); } catch (e) { /* ignore */ }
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
    const kb = video ? L.kenBurnsAt(progress) : { scale: 1, dx: 0, dy: 0 };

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

    const kf = video ? L.videoKeyframes(f.seconds) : null;
    const a = (from, to) => { // element opacity from animation progress
      if (!video) return 1;
      if (progress <= from) return 0;
      if (progress >= to) return 1;
      return L.easeOutCubic((progress - from) / (to - from));
    };
    const slide = (from, to) => { // upward slide offset (px) while fading in
      if (!video) return 0;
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
    ctx.fillText(String(design.brand || '').toUpperCase(), zones.brand.x * W, zones.brand.y * H + H * 0.028);
    ctx.restore();

    // headline
    const hSize = Math.round(H * (f.h >= f.w ? 0.085 : 0.11));
    const h = L.fitLines(ctx, design.headline, maxW, 3, hSize, font);
    ctx.save();
    ctx.globalAlpha = a(kf ? kf.headlineIn : 0, kf ? kf.headlineDone : 1);
    ctx.fillStyle = design.textColor;
    ctx.font = `${font.weight} ${h.size}px ${font.family}`;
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
    if (name === 'home') { stopVideo(); renderAdsList(); drawHowto(); }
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
  $('#btn-start').addEventListener('click', () => { state.editingId = null; state.draft = L.blankDesign(); voiceScriptKey = null; saveState(); showView('builder'); gotoStep(1); });

  /* ---------------- step 1: format + template ---------------- */
  function renderStep1() {
    const d = state.draft;
    $('#format-grid').innerHTML = L.FORMATS.map((f) => {
      const portrait = f.h >= f.w;
      const shapeW = portrait ? 34 : 64, shapeH = portrait ? 54 : 30;
      return `<button type="button" class="format-card ${d.format === f.id ? 'selected' : ''}" data-format="${f.id}">
        <span class="f-shape" style="width:${shapeW}px;height:${shapeH}px"></span>
        <span class="f-name">${f.label}</span>
        <span class="f-size">${f.w} × ${f.h}${f.seconds ? ' · ' + f.seconds + 's' : ''}</span>
      </button>`;
    }).join('');
    $('#template-grid').innerHTML = L.TEMPLATES.map((t) => {
      const g = L.getGradient(t.gradient);
      return `<button type="button" class="template-card ${d.template === t.id ? 'selected' : ''}" data-template="${t.id}" style="background:${g.css}">${t.name}</button>`;
    }).join('');
    $$('#format-grid .format-card').forEach((b) => b.addEventListener('click', () => {
      state.draft.format = b.dataset.format; saveState(); renderStep1(); clearExportStatus();
    }));
    $$('#template-grid .template-card').forEach((b) => b.addEventListener('click', () => {
      state.draft = L.applyTemplate(state.draft, b.dataset.template); saveState(); renderStep1(); clearExportStatus();
    }));
  }

  /* ---------------- step 2: editor ---------------- */
  const TEXT_COLORS = ['#ffffff', '#111111', '#ffd200', '#ff5e62', '#38ef7d', '#7b2ff7'];
  function renderPickers() {
    const d = state.draft;
    $('#bg-swatches').innerHTML = L.GRADIENTS.map((g) =>
      `<button type="button" class="swatch ${d.gradient === g.id && !d.imageKey ? 'selected' : ''}" data-gradient="${g.id}" style="background:${g.css}" aria-label="Background ${g.name}"></button>`).join('')
      + `<button type="button" class="swatch ${d.imageKey ? 'selected' : ''}" data-bg="photo" aria-label="Use uploaded photo" style="background:repeating-linear-gradient(45deg,#888 0 6px,#555 6px 12px)">📷</button>`;
    $('#pattern-row').innerHTML = L.PATTERNS.map((p) =>
      `<button type="button" class="chip ${d.pattern === p.id ? 'selected' : ''}" data-pattern="${p.id}">${p.name}</button>`).join('');
    $('#text-colors').innerHTML = TEXT_COLORS.map((c) =>
      `<button type="button" class="swatch text-swatch ${d.textColor === c ? 'selected' : ''}" data-textcolor="${c}" style="background:${c}" aria-label="Text colour ${c}"></button>`).join('');
    $('#font-row').innerHTML = L.FONTS.map((f) =>
      `<button type="button" class="chip ${d.font === f.id ? 'selected' : ''}" data-font="${f.id}">${f.name}</button>`).join('');
    $('#layout-row').innerHTML = L.LAYOUTS.map((l) =>
      `<button type="button" class="chip ${d.layout === l.id ? 'selected' : ''}" data-layout="${l.id}">${l.name}</button>`).join('');
    $$('#bg-swatches .swatch').forEach((b) => b.addEventListener('click', () => {
      if (b.dataset.bg === 'photo') { if (state.draft.imageKey) { saveState(); renderPickers(); renderPreview(); } return; }
      state.draft.gradient = b.dataset.gradient; state.draft.imageKey = null;
      saveState(); renderPickers(); renderPreview();
    }));
    $$('#pattern-row .chip').forEach((b) => b.addEventListener('click', () => { state.draft.pattern = b.dataset.pattern; saveState(); renderPickers(); renderPreview(); }));
    $$('#text-colors .swatch').forEach((b) => b.addEventListener('click', () => { state.draft.textColor = b.dataset.textcolor; state.draft.accentColor = b.dataset.textcolor; saveState(); renderPickers(); renderPreview(); }));
    $$('#font-row .chip').forEach((b) => b.addEventListener('click', () => { state.draft.font = b.dataset.font; saveState(); renderPickers(); renderPreview(); }));
    $$('#layout-row .chip').forEach((b) => b.addEventListener('click', () => { state.draft.layout = b.dataset.layout; saveState(); renderPickers(); renderPreview(); }));
  }
  function syncEditor() {
    const d = state.draft;
    $('#f-headline').value = d.headline || '';
    $('#f-sub').value = d.sub || '';
    $('#f-cta').value = d.cta || '';
    $('#f-brand').value = d.brand || '';
    $('#upload-note').textContent = d.imageKey ? 'Photo attached — pick a gradient above to switch back.' : '';
    renderStyleChips();
    renderPickers();
    renderPreview();
  }
  function bindField(id, key) {
    $(id).addEventListener('input', (e) => {
      state.draft[key] = e.target.value; saveState(); renderPreview(); showProblems();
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
      state.draft.imageKey = key; saveState();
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
  let aiStyle = 'photo';
  function renderStyleChips() {
    $('#style-row').innerHTML = L.IMAGE_STYLES.map((s) =>
      `<button type="button" class="chip ${aiStyle === s.id ? 'selected' : ''}" data-style="${s.id}">${s.name}</button>`).join('');
    $$('#style-row .chip').forEach((b) => b.addEventListener('click', () => { aiStyle = b.dataset.style; renderStyleChips(); }));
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
  async function generateImage(isRegen) {
    const prompt = ($('#f-prompt').value || '').trim();
    const status = $('#ai-image-status');
    const btn = $('#btn-gen-image');
    if (!prompt) { status.textContent = 'Describe the picture first — a few words is enough.'; return; }
    btn.disabled = true;
    status.textContent = 'Dreaming it up… this can take a few seconds.';
    // One automatic retry: free-tier functions can time out on a slow first call.
    for (let attempt = 0; attempt < 2; attempt++) {
      try {
        const r = await apiPost('/api/generate-image', { prompt, style: aiStyle, aspect: L.aspectForFormat(state.draft.format) }, 55000);
        if (r.ok) {
          const data = await r.json();
          if (!data.image) throw new Error('no image');
          const key = 'img-ai-' + Date.now();
          await idbPut('images', key, data.image);
          imageCache.delete(key);
          state.draft.imageKey = key; saveState();
          $('#btn-regen-image').hidden = false;
          status.textContent = 'AI image ready — it’s your background now. Tap Regenerate for another take.';
          renderPickers(); renderPreview();
          btn.disabled = false;
          return;
        }
        status.textContent = aiErrorText(r.status, 'image');
        btn.disabled = false;
        return;
      } catch (e) {
        if (attempt === 0) { status.textContent = 'Still working… trying once more.'; continue; }
        status.textContent = aiErrorText(0, 'image');
      }
    }
    btn.disabled = false;
  }
  $('#btn-gen-image').addEventListener('click', () => generateImage(false));
  $('#btn-regen-image').addEventListener('click', () => generateImage(true));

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
        saveState(); syncEditor();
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
      state.draft.voiceTakeId = id; saveState();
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
    videoState.elapsed = 0;
    const isVideo = f.kind === 'video';
    $('#video-controls').hidden = !isVideo;
    $('#audio-section').hidden = !isVideo;
    $('#btn-export-video').hidden = !isVideo;
    $('#btn-export-png').hidden = isVideo;
    $('#video-time').textContent = `0:00 / ${L.formatClock(f.seconds)}`;
    $('#video-progress').style.width = '0%';
    $('#f-music').checked = !!d.music;
    syncVoiceScript();
    renderTakes();
  }
  $('#f-music').addEventListener('change', (e) => { state.draft.music = e.target.checked; saveState(); });

  $('#btn-play').addEventListener('click', async () => {
    const d = state.draft, f = L.getFormat(d.format);
    if (videoState.playing) { stopVideo(); renderInto($('#final-canvas'), d, 1); return; }
    videoState.playing = true;
    $('#btn-play').textContent = '⏸ Pause';
    const canvas = $('#final-canvas');
    const ctx = canvas.getContext('2d');
    const img = await getUploadImage(d);
    const t0 = performance.now() - videoState.elapsed * 1000;
    // voiceover, if attached
    if (d.voiceTakeId && audioCache.has(d.voiceTakeId)) {
      const take = audioCache.get(d.voiceTakeId);
      const el = new Audio(take.url);
      el.currentTime = videoState.elapsed;
      el.play().catch(() => {});
      videoState.audioEl = el;
    }
    // music bed, if on
    if (d.music) {
      const ac = new (window.AudioContext || window.webkitAudioContext)();
      const dest = ac.createMediaStreamDestination();
      videoState.audioCtx = ac;
      videoState.musicNodes = startMusic(ac, dest, f.seconds);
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
      state.draft.voiceTakeId = b.dataset.attach; saveState(); renderTakes();
    }));
    $$('#takes-list [data-del-take]').forEach((b) => b.addEventListener('click', async () => {
      const id = b.dataset.delTake;
      await idbDel('audio', id);
      audioCache.delete(id);
      takes = takes.filter((t) => t.id !== id);
      if (state.draft.voiceTakeId === id) { state.draft.voiceTakeId = null; saveState(); }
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
      downloadBlob(blob, L.exportFileName(d, 'png'));
      status.textContent = `Saved ${f.w} × ${f.h} PNG.`;
    } catch (e) { status.textContent = 'PNG export failed — try again.'; }
  });
  function pickVideoMime() {
    const cands = ['video/webm;codecs=vp9,opus', 'video/webm;codecs=vp8,opus', 'video/webm', ''];
    for (const c of cands) { try { if (!c || MediaRecorder.isTypeSupported(c)) return c; } catch (e) {} }
    return '';
  }
  $('#btn-export-video').addEventListener('click', async () => {
    const d = state.draft, f = L.getFormat(d.format);
    const status = $('#export-status');
    const btn = $('#btn-export-video');
    btn.disabled = true;
    status.textContent = 'Recording video… 0:00 / ' + L.formatClock(f.seconds);
    try {
      // Export at the format's real size on a dedicated canvas (not the preview).
      const canvas = document.createElement('canvas');
      canvas.width = f.w; canvas.height = f.h;
      const ctx = canvas.getContext('2d');
      const img = await getUploadImage(d);
      const stream = canvas.captureStream(30);
      // audio graph: voiceover and/or music bed into one destination
      let audioCtx = null, audioDest = null;
      const audioTracks = [];
      if (d.music || d.voiceTakeId) {
        audioCtx = new (window.AudioContext || window.webkitAudioContext)();
        audioDest = audioCtx.createMediaStreamDestination();
        if (d.music) startMusic(audioCtx, audioDest, f.seconds);
        if (d.voiceTakeId && audioCache.has(d.voiceTakeId)) {
          const take = audioCache.get(d.voiceTakeId);
          const buf = await audioCtx.decodeAudioData(await take.blob.arrayBuffer());
          const src = audioCtx.createBufferSource(); src.buffer = buf; src.connect(audioDest);
          src.start();
        }
        audioTracks.push(...audioDest.stream.getAudioTracks());
      }
      const recStream = new MediaStream([...stream.getVideoTracks(), ...audioTracks]);
      const mime = pickVideoMime();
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
          $('#video-progress').style.width = (p * 100).toFixed(1) + '%';
          $('#video-time').textContent = `${L.formatClock(el)} / ${L.formatClock(f.seconds)}`;
          status.textContent = `Recording video… ${L.formatClock(el)} / ${L.formatClock(f.seconds)}`;
          if (p >= 1) resolve(); else requestAnimationFrame(tick);
        };
        tick();
      });
      rec.stop();
      await done;
      if (audioCtx) await audioCtx.close().catch(() => {});
      const blob = new Blob(chunks, { type: rec.mimeType || 'video/webm' });
      if (!blob.size) throw new Error('empty recording');
      downloadBlob(blob, L.exportFileName(d, 'webm'));
      status.textContent = `Saved video (${(blob.size / 1024).toFixed(0)} KB).`;
    } catch (e) {
      status.textContent = 'Video export failed — try again (' + (e.message || 'unknown error') + ').';
    } finally { btn.disabled = false; }
  });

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
      state.draft = JSON.parse(JSON.stringify(ad.design));
      state.editingId = ad.id; saveState();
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
      state.ads = state.ads.filter((a) => a.id !== b.dataset.del);
      saveState(); renderAdsList();
    }));
  }
  function escapeHtml(s) {
    return String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  }
  $('#btn-save-ad').addEventListener('click', async () => {
    const d = JSON.parse(JSON.stringify(state.draft));
    let thumb = null;
    try { thumb = await renderThumb(d); } catch (e) {}
    if (state.editingId) {
      const ad = state.ads.find((a) => a.id === state.editingId);
      if (ad) { ad.design = d; ad.thumb = thumb; }
      state.editingId = null;
    } else {
      state.ads.unshift({ id: 'ad-' + Date.now(), design: d, createdAt: Date.now(), thumb });
    }
    saveState();
    $('#export-status').textContent = 'Saved to My ads.';
    renderAdsList();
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
    try { localStorage.removeItem(LS_KEY); } catch (e) {}
    await idbClear('images').catch(() => {});
    await idbClear('audio').catch(() => {});
    imageCache.clear(); audioCache.clear(); takes = [];
    state.ads = []; state.draft = L.blankDesign(); state.editingId = null;
    voiceScriptKey = null;
    clearExportStatus();
    seedAds();
    renderStep1(); renderAdsList(); drawHowto();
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
  drawHowto();
  showView('home');
})();
