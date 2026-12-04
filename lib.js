/* AdMaker pure logic — no DOM, no browser APIs. Node-testable.
   The app (app.js) loads this first and uses window.AdLib. */
const AdLib = (() => {
  /* ---------------- formats ---------------- */
  const FORMATS = [
    { id: 'image-square', kind: 'image', label: 'Image · Square', size: '1:1', w: 1080, h: 1080, seconds: 0 },
    { id: 'image-story', kind: 'image', label: 'Image · Story', size: '9:16', w: 1080, h: 1920, seconds: 0 },
    { id: 'image-landscape', kind: 'image', label: 'Image · Wide', size: '16:9', w: 1920, h: 1080, seconds: 0 },
    { id: 'poster', kind: 'poster', label: 'Poster', size: '4:5', w: 1080, h: 1350, seconds: 0 },
    { id: 'video-15', kind: 'video', label: 'Video · 15s', size: '9:16', w: 720, h: 1280, seconds: 15 },
    { id: 'video-30', kind: 'video', label: 'Video · 30s', size: '16:9', w: 1280, h: 720, seconds: 30 },
  ];
  const getFormat = (id) => FORMATS.find((f) => f.id === id) || FORMATS[0];
  const isVideoFormat = (id) => getFormat(id).kind === 'video';

  /* ---------------- platform presets ---------------- */
  // Named shortcuts that map to the six real formats — no new sizes, so
  // nothing new to render or export; the value is the name + the note.
  const PLATFORM_PRESETS = [
    { id: 'ig-post', name: 'Instagram post', format: 'image-square', note: '1:1 · feed' },
    { id: 'ig-story', name: 'Instagram Story / Reel', format: 'image-story', note: '9:16 · full screen' },
    { id: 'tiktok', name: 'TikTok', format: 'video-15', note: '9:16 · 15s vertical' },
    { id: 'shorts', name: 'YouTube Shorts', format: 'video-15', note: '9:16 · 15s vertical' },
    { id: 'linkedin', name: 'LinkedIn landscape', format: 'image-landscape', note: '16:9 · feed' },
    { id: 'facebook', name: 'Facebook ad', format: 'poster', note: '4:5 · feed' },
    { id: 'print', name: 'Print poster', format: 'poster', note: '4:5 · print ratio' },
  ];
  const getPlatformPreset = (id) => PLATFORM_PRESETS.find((p) => p.id === id) || null;

  /* ---------------- templates ---------------- */
  const TEMPLATES = [
    { id: 'sale', name: 'Sale', headline: 'BIG SALE', sub: 'Up to 50% off everything. This weekend only.', cta: 'Shop now', gradient: 'sunset', font: 'bold' },
    { id: 'launch', name: 'New launch', headline: 'Something new is here', sub: 'Meet the next big thing. Be first to try it.', cta: 'Learn more', gradient: 'violet', font: 'modern' },
    { id: 'event', name: 'Event', headline: "You're invited", sub: 'Join us Saturday, 6 PM. Food, music & friends.', cta: 'Save my spot', gradient: 'teal', font: 'serif' },
    { id: 'service', name: 'Service', headline: 'We do it for you', sub: 'Fast, friendly and done right — every time.', cta: 'Book today', gradient: 'leaf', font: 'modern' },
    { id: 'hiring', name: 'Hiring', headline: 'Join our team', sub: "We're hiring. Great people, real growth, good pay.", cta: 'Apply now', gradient: 'ocean', font: 'bold' },
    { id: 'offer', name: 'Offer', headline: 'Limited-time offer', sub: 'Get 20% off your first order. Ends Sunday.', cta: 'Claim offer', gradient: 'amber', font: 'playful' },
  ];
  const getTemplate = (id) => TEMPLATES.find((t) => t.id === id) || TEMPLATES[0];

  /* ---------------- backgrounds ---------------- */
  // gradients: canvas-safe two-stop pairs + a CSS string for the UI
  const GRADIENTS = [
    { id: 'sunset', name: 'Sunset', c1: '#ff5e62', c2: '#ff9966', css: 'linear-gradient(135deg,#ff5e62,#ff9966)' },
    { id: 'violet', name: 'Violet', c1: '#7b2ff7', c2: '#2e86ff', css: 'linear-gradient(135deg,#7b2ff7,#2e86ff)' },
    { id: 'teal', name: 'Teal', c1: '#00b09b', c2: '#96c93d', css: 'linear-gradient(135deg,#00b09b,#96c93d)' },
    { id: 'leaf', name: 'Leaf', c1: '#11998e', c2: '#38ef7d', css: 'linear-gradient(135deg,#11998e,#38ef7d)' },
    { id: 'ocean', name: 'Ocean', c1: '#2193b0', c2: '#6dd5ed', css: 'linear-gradient(135deg,#2193b0,#6dd5ed)' },
    { id: 'amber', name: 'Amber', c1: '#f7971e', c2: '#ffd200', css: 'linear-gradient(135deg,#f7971e,#ffd200)' },
    { id: 'berry', name: 'Berry', c1: '#cc2b5e', c2: '#753a88', css: 'linear-gradient(135deg,#cc2b5e,#753a88)' },
    { id: 'midnight', name: 'Midnight', c1: '#232526', c2: '#414345', css: 'linear-gradient(135deg,#232526,#414345)' },
  ];
  const getGradient = (id) => GRADIENTS.find((g) => g.id === id) || GRADIENTS[0];
  const PATTERNS = [
    { id: 'none', name: 'Plain' },
    { id: 'dots', name: 'Dots' },
    { id: 'stripes', name: 'Stripes' },
    { id: 'diagonal', name: 'Diagonal' },
    { id: 'grid', name: 'Grid' },
  ];
  const getPattern = (id) => PATTERNS.find((p) => p.id === id) || PATTERNS[0];

  /* ---------------- fonts & layouts ---------------- */
  const FONTS = [
    { id: 'bold', name: 'Bold', family: "'Arial Black','Helvetica Neue',Arial,sans-serif", weight: 900 },
    { id: 'modern', name: 'Modern', family: "system-ui,-apple-system,'Segoe UI',sans-serif", weight: 700 },
    { id: 'serif', name: 'Elegant', family: "Georgia,'Times New Roman',serif", weight: 700 },
    { id: 'playful', name: 'Playful', family: "'Trebuchet MS','Comic Sans MS',sans-serif", weight: 800 },
  ];
  const getFont = (id) => FONTS.find((f) => f.id === id) || FONTS[0];
  const LAYOUTS = [
    { id: 'top', name: 'Text top' },
    { id: 'center', name: 'Text centre' },
    { id: 'bottom', name: 'Text bottom' },
  ];
  const getLayout = (id) => LAYOUTS.find((l) => l.id === id) || LAYOUTS[1];

  /* ---------------- pure helpers ---------------- */
  const clamp = (n, lo, hi) => Math.min(hi, Math.max(lo, n));

  function slugify(text) {
    return (text || 'ad')
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '')
      .slice(0, 40) || 'ad';
  }
  function exportFileName(design, ext) {
    const f = getFormat(design.format);
    const stamp = new Date().toISOString().slice(0, 10);
    return `${slugify(design.headline)}-${f.id}-${stamp}.${ext}`;
  }
  // mm:ss clock for the voiceover timer
  function formatClock(totalSeconds) {
    const s = Math.max(0, Math.floor(totalSeconds));
    return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
  }
  /* ---------------- video animation options ---------------- */
  // animType: 'rise' = slide up + fade (the original look); 'fade' = fade
  // only, no motion; 'zoom' = stronger Ken Burns + fade. animSpeed scales
  // the entrance window (2x = entrances finish in half the time);
  // animEntrance shifts the sub/CTA entrances earlier or later.
  const ANIMATION_TYPES = [
    { id: 'rise', name: 'Rise' },
    { id: 'fade', name: 'Fade' },
    { id: 'zoom', name: 'Zoom' },
  ];
  const ANIMATION_SPEEDS = [0.5, 1, 1.5, 2];
  const ANIMATION_ENTRANCES = [
    { id: 'early', name: 'Early', factor: 0.7 },
    { id: 'normal', name: 'Normal', factor: 1 },
    { id: 'late', name: 'Late', factor: 1.35 },
  ];
  const getAnimationType = (id) => ANIMATION_TYPES.find((a) => a.id === id) || ANIMATION_TYPES[0];
  const getEntrance = (id) => ANIMATION_ENTRANCES.find((e) => e.id === id) || ANIMATION_ENTRANCES[1];
  // Video animation keyframes as fractions of the total duration.
  // opts: { speed, entrance } — speed compresses the entrance window,
  // entrance shifts sub/CTA later/earlier; the result stays ordered and
  // inside [0, 1] for every combination.
  function videoKeyframes(seconds, opts) {
    const o = opts || {};
    const speed = ANIMATION_SPEEDS.includes(o.speed) ? o.speed : 1;
    const shift = getEntrance(o.entrance).factor;
    const scale = (f) => clamp((f * shift) / speed, 0, 0.9);
    // Enforce ordering after clamping: each step is at least the previous.
    const headlineDone = scale(0.18);
    const subIn = Math.max(headlineDone, scale(0.18));
    const subDone = Math.max(subIn, scale(0.5));
    const ctaIn = Math.max(subDone, scale(0.55));
    const ctaDone = Math.max(ctaIn, scale(0.8));
    // The hold starts after everything is in — at slow speeds the
    // entrances run late, so the hold slides later too (never past 0.98).
    const holdAt = Math.min(0.98, Math.max(0.85, ctaDone + 0.05));
    return {
      headlineIn: 0.0, headlineDone,
      subIn, subDone,
      ctaIn, ctaDone,
      holdAt, end: 1.0,
      duration: seconds,
    };
  }
  // easeOutCubic, pure — used by the canvas animation
  function easeOutCubic(t) { return 1 - Math.pow(1 - clamp(t, 0, 1), 3); }
  // Ken Burns: slow zoom + drift over the video. Returns scale and offsets (fractions of W/H).
  // 'zoom' doubles the zoom; 'fade' has no motion at all.
  function kenBurnsAt(progress, animType) {
    const p = clamp(progress, 0, 1);
    if (animType === 'fade') return { scale: 1, dx: 0, dy: 0 };
    const z = animType === 'zoom' ? 0.15 : 0.08;
    return { scale: 1 + z * p, dx: -0.02 * p, dy: -0.015 * p };
  }
  // Does this animation type slide text up as it fades in? Only 'rise'.
  function animSlides(animType) { return (animType || 'rise') === 'rise'; }
  // Text-block zones as fractions of canvas W/H for a layout.
  // Returns { brand, headline, sub, cta } each { x, y, w, align } (y = top of block).
  function layoutZones(formatId, layoutId) {
    const f = getFormat(formatId);
    const portrait = f.h >= f.w;
    // Safe-area padding: text never sits within 8% (portrait) / 7%
    // (landscape) of an edge, so nothing is clipped by the frame.
    const pad = portrait ? 0.08 : 0.07;
    const zones = {
      brand: { x: 0.5, y: 0.045, w: 1 - pad * 2, align: 'center' },
      cta: { x: 0.5, y: 0, w: 1 - pad * 2, align: 'center' },
    };
    if (layoutId === 'top') {
      zones.headline = { x: 0.5, y: 0.16, w: 1 - pad * 2, align: 'center' };
      zones.sub = { x: 0.5, y: 0.48, w: 1 - pad * 2, align: 'center' };
      zones.cta.y = 0.82;
    } else if (layoutId === 'bottom') {
      zones.headline = { x: 0.5, y: 0.52, w: 1 - pad * 2, align: 'center' };
      zones.sub = { x: 0.5, y: 0.74, w: 1 - pad * 2, align: 'center' };
      zones.cta.y = 0.88;
      zones.brand.y = 0.045;
    } else { // center
      zones.headline = { x: 0.5, y: 0.34, w: 1 - pad * 2, align: 'center' };
      zones.sub = { x: 0.5, y: 0.58, w: 1 - pad * 2, align: 'center' };
      zones.cta.y = 0.8;
    }
    return zones;
  }
  // Validation for the editor — returns a list of plain-word problems.
  function validateDesign(d) {
    const problems = [];
    if (!d.headline || !d.headline.trim()) problems.push('Add a headline');
    if (d.headline && d.headline.length > 60) problems.push('Headline is too long — keep it under 60 characters');
    if (d.sub && d.sub.length > 140) problems.push('Subtext is too long — keep it under 140 characters');
    if (d.cta && d.cta.length > 24) problems.push('Button text is too long — keep it under 24 characters');
    if (!getFormat(d.format)) problems.push('Pick a format');
    return problems;
  }
  const VOICE_MAX_SECONDS = 120;
  function voiceOverLimit(seconds) { return seconds >= VOICE_MAX_SECONDS; }

  /* ---------------- AI helpers (prompt-to-ad) ---------------- */
  /* Image styles — tuned Dec 4 for a polished, professional ad look.
     Each line carries lighting, composition, palette, depth, texture and
     mood, not just a one-word genre, so the model renders an ad visual
     rather than a generic stock image. The Gemini image endpoint has no
     separate negative-prompt field, so negatives are folded into positive
     phrasing ("clean composition", "no text…") in buildImagePrompt. */
  const IMAGE_STYLES = [
    { id: 'photo', name: 'Photo', line: 'Photorealistic advertising photograph, shot on a 50mm lens, soft directional daylight, shallow depth of field, true-to-life colour, crisp detail, clean professional composition with one clear subject.' },
    { id: 'illustration', name: 'Illustration', line: 'Flat modern vector illustration, clean geometric shapes, generous negative space, harmonious limited colour palette, subtle grain texture, polished editorial advertising style.' },
    { id: 'minimal', name: 'Minimal', line: 'Minimal premium composition, one hero subject, vast calm negative space, soft muted tones with one warm accent, gentle diffused light, quiet confident mood, high-end brand-campaign feel.' },
    { id: 'bold', name: 'Bold', line: 'Bold high-energy advertising shot, vivid saturated colour, dramatic directional light with strong shadows, dynamic angle, punchy contrast, crisp edges, made to stop the scroll.' },
    { id: 'premium', name: 'Premium', line: 'Luxury editorial photograph, rich warm tones, elegant materials, marble, silk and soft gold accents, soft window light, refined balanced composition, understated premium mood.' },
    { id: 'vibrant', name: 'Vibrant', line: 'Vibrant social-media photograph, saturated candy colours, playful energy, golden-hour glow, lively composition, fresh and fun, made for the feed.' },
  ];
  const getImageStyle = (id) => IMAGE_STYLES.find((s) => s.id === id) || IMAGE_STYLES[0];
  // Gemini aspect ratios supported by gemini-2.5-flash-image.
  function aspectForFormat(formatId) {
    const f = getFormat(formatId);
    if (f.w === f.h) return '1:1';
    if (f.h > f.w) return f.id === 'poster' ? '4:5' : '9:16';
    return '16:9';
  }
  // Client-side mirror of the server prompt (the server rebuilds it
  // authoritatively; this is what the user sees + what tests check).
  // The user's words are capped at 400 chars so a pasted paragraph can't
  // balloon the prompt past the model's useful length.
  function buildImagePrompt(userPrompt, styleId) {
    const style = getImageStyle(styleId);
    return `${style.line} Advertisement background visual: ${String(userPrompt || '').trim().slice(0, 400)}. ` +
      'No text, no words, no letters, no logos, no watermark. Leave clear space for overlay text.';
  }
  function truncateToWords(text, maxChars) {
    const t = String(text || '').trim();
    if (t.length <= maxChars) return t;
    const cut = t.slice(0, maxChars);
    const lastSpace = cut.lastIndexOf(' ');
    // Cut at the last word boundary when it keeps at least half the text;
    // otherwise (one huge word) keep the raw cut.
    return (lastSpace >= maxChars / 2 ? cut.slice(0, lastSpace) : cut).trim();
  }
  // Voiceover script for a video ad, capped at the Orpheus 200-char limit.
  function buildVoiceScript(design) {
    const raw = [design.headline, design.sub].filter(Boolean).join('. ');
    return truncateToWords(raw, 200);
  }
  // Derivation key for the voiceover script: the script is (re)derived from
  // the current ad whenever any of these change — never another ad's text.
  function voiceScriptKey(editingId, design) {
    return [editingId || '', design.format, design.template, design.headline, design.sub].join('');
  }

  /* ---------------- audio controls ---------------- */
  const clampVolume = (v) => clamp(Number(v) || 0, 0, 1);
  // Where a voiceover take plays inside a video of `seconds`: offset delays
  // the start, trim skips that many seconds off the front of the take.
  // Returns { startAt, skip, playFor } — playFor never runs past the video end.
  function voicePlayWindow(takeDuration, offset, trim, videoSeconds) {
    const startAt = clamp(Number(offset) || 0, 0, Math.max(0, (videoSeconds || 0) - 0.5));
    const skip = clamp(Number(trim) || 0, 0, Math.max(0, takeDuration || 0));
    const playFor = Math.max(0, Math.min((takeDuration || 0) - skip, (videoSeconds || 0) - startAt));
    return { startAt, skip, playFor };
  }

  /* ---------------- export helpers ---------------- */
  function formatBytes(n) {
    const b = Math.max(0, Math.round(n || 0));
    if (b < 1024) return b + ' B';
    if (b < 1024 * 1024) return (b / 1024).toFixed(1) + ' KB';
    return (b / (1024 * 1024)).toFixed(1) + ' MB';
  }
  // Export progress: elapsed seconds into a `total`-second video export.
  // Returns { pct, remaining } — remaining is the honest time left.
  function exportProgress(elapsed, total) {
    const t = Math.max(1, total || 1);
    const e = clamp(elapsed || 0, 0, t);
    return { pct: Math.round((e / t) * 100), remaining: Math.max(0, Math.ceil(t - e)) };
  }
  // MediaRecorder mime pickers — pure, the browser passes isTypeSupported.
  // mp4 works in Safari (iPhone/Mac) but NOT in Chrome; webm is the
  // fallback everywhere. Never rename a webm to .mp4 — no mp4, no MP4 button.
  function pickVideoMime(cands, isSupported) {
    const list = cands || ['video/webm;codecs=vp9,opus', 'video/webm;codecs=vp8,opus', 'video/webm', ''];
    for (const c of list) {
      try { if (!c || isSupported(c)) return c; } catch (e) { /* ignore */ }
    }
    return '';
  }
  function pickMp4Mime(isSupported) {
    try { return isSupported('video/mp4') ? 'video/mp4' : null; } catch (e) { return null; }
  }
  function sanitizeFileName(name) {
    return (name || '')
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '')
      .slice(0, 60) || 'ad';
  }
  // Custom name wins when the user typed one; otherwise the headline slug.
  function exportFileNameCustom(design, ext, customName) {
    const f = getFormat(design.format);
    const stamp = new Date().toISOString().slice(0, 10);
    const base = (customName || '').trim() ? sanitizeFileName(customName) : slugify(design.headline);
    return `${base}-${f.id}-${stamp}.${ext}`;
  }

  /* ---------------- preview zoom ---------------- */
  const ZOOM_LEVELS = [
    { id: 'fit', name: 'Fit to screen' },
    { id: '50', name: '50%' },
    { id: '75', name: '75%' },
    { id: '100', name: '100%' },
  ];
  const getZoom = (id) => ZOOM_LEVELS.find((z) => z.id === id) || ZOOM_LEVELS[0];
  // Display width of the preview canvas as % of its column. 'fit' fills the
  // column (CSS also caps its height so tall formats stay above the fold).
  function zoomWidthPct(zoomId) {
    return zoomId === '50' ? 50 : zoomId === '75' ? 75 : 100;
  }

  /* ---------------- undo / redo (draft history) ---------------- */
  // History is { past: [snapshot...], present: snapshot, future: [snapshot...] }.
  // Snapshots are plain draft JSON; equality is by JSON string.
  function historyNew(snapshot, max) {
    return { past: [], present: snapshot, future: [], max: max || 50 };
  }
  // Persisted form: { past, present, future } — plain JSON, no functions.
  // The app stores this beside the draft so Undo/Redo survive a reload.
  function historySerialize(h) {
    return { past: (h.past || []).slice(-50), present: h.present, future: (h.future || []).slice(0, 50) };
  }
  // Restore a stored history, or a fresh one when the stored value is
  // missing/corrupt. Snapshots must be strings that parse as JSON.
  function historyRestore(obj, fallbackSnapshot, max) {
    const ok = (a) => Array.isArray(a) && a.every((s) => typeof s === 'string');
    try {
      if (obj && typeof obj.present === 'string' && ok(obj.past) && ok(obj.future)) {
        JSON.parse(obj.present);
        obj.past.forEach((s) => JSON.parse(s));
        obj.future.forEach((s) => JSON.parse(s));
        return { past: obj.past.slice(-(max || 50)), present: obj.present, future: obj.future.slice(0, max || 50), max: max || 50 };
      }
    } catch (e) { /* fall through */ }
    return historyNew(fallbackSnapshot, max);
  }
  function historyPush(h, snapshot) {
    if (JSON.stringify(snapshot) === JSON.stringify(h.present)) return h;
    const past = [...h.past, h.present].slice(-(h.max || 50));
    return { past, present: snapshot, future: [], max: h.max || 50 };
  }
  function historyUndo(h) {
    if (!h.past.length) return h;
    const present = h.past[h.past.length - 1];
    return { past: h.past.slice(0, -1), present, future: [h.present, ...h.future], max: h.max || 50 };
  }
  function historyRedo(h) {
    if (!h.future.length) return h;
    const present = h.future[0];
    return { past: [...h.past, h.present], present, future: h.future.slice(1), max: h.max || 50 };
  }

  /* ---------------- colour contrast (template quality) ---------------- */
  // Relative luminance of a #rrggbb colour, 0 (black) to 1 (white).
  function hexLuminance(hex) {
    const m = /^#?([0-9a-f]{6})$/i.exec(String(hex || '').trim());
    if (!m) return 0;
    const ch = (i) => {
      const v = parseInt(m[1].slice(i, i + 2), 16) / 255;
      return v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4);
    };
    return 0.2126 * ch(0) + 0.7152 * ch(2) + 0.0722 * ch(4);
  }
  // WCAG contrast ratio between two #rrggbb colours.
  function contrastRatio(a, b) {
    const l1 = hexLuminance(a), l2 = hexLuminance(b);
    const hi = Math.max(l1, l2), lo = Math.min(l1, l2);
    return (hi + 0.05) / (lo + 0.05);
  }
  // A gradient is "light" when its average stop luminance is high — white
  // text on it needs a soft shadow to stay readable (amber is the worst:
  // white on #ffd200 is ~1.9:1 with no shadow).
  function isLightGradient(g) {
    if (!g || !g.c1 || !g.c2) return false;
    return (hexLuminance(g.c1) + hexLuminance(g.c2)) / 2 > 0.45;
  }
  // Text shadow for canvas text, or null when the background is dark enough.
  function textShadowFor(design, hasImage) {
    if (hasImage) return null; // uploaded/AI photos already get a dark overlay
    return isLightGradient(getGradient(design.gradient))
      ? { color: 'rgba(0,0,0,0.45)', blur: 0.012 }
      : null;
  }

  /* ---------------- canvas text fitting (pure, ctx-injected) ---------------- */
  // Split text into lines that fit maxWidth (ctx needs measureText only).
  function wrapLines(ctx, text, maxWidth) {
    const words = String(text || '').split(/\s+/).filter(Boolean);
    const lines = [];
    let line = '';
    for (const w of words) {
      const test = line ? line + ' ' + w : w;
      if (ctx.measureText(test).width <= maxWidth || !line) line = test;
      else { lines.push(line); line = w; }
    }
    if (line) lines.push(line);
    return lines;
  }
  // Fit text to at most maxLines, shrinking from startSize (min 10px).
  // Always measures at least once, even when startSize is small — a preview
  // canvas is short (e.g. 540px tall), so a 17px subtext start size must
  // still produce lines (a `while (size >= 18)` loop never ran at 17px and
  // the subtext silently vanished from every preview).
  function fitLines(ctx, text, maxWidth, maxLines, startSize, font) {
    let size = Math.max(startSize, 10);
    let lines = [];
    for (;;) {
      ctx.font = `900 ${size}px ${font.family}`;
      lines = wrapLines(ctx, text, maxWidth);
      if (lines.length <= maxLines || size <= 10) break;
      size = Math.max(10, size - 4);
    }
    return { lines: lines.slice(0, maxLines), size };
  }

  /* ---------------- swipe helpers (pure) ---------------- */
  // Horizontal swipe direction from a drag delta: -1 left, 1 right, 0 none.
  // Needs a real drag: over 50px and clearly more horizontal than vertical.
  function swipeDirection(dx, dy) {
    if (Math.abs(dx) > 50 && Math.abs(dx) > Math.abs(dy) * 1.5) return dx < 0 ? -1 : 1;
    return 0;
  }
  // A click right after a drag is the drag's own click, not a tap: suppress
  // it only when the click lands far (>30px) from where the drag started.
  // A real tap's click lands within a few px of its pointerdown, so it passes.
  function isDragEndClick(downX, downY, clickX, clickY) {
    return Math.hypot(clickX - downX, clickY - downY) > 30;
  }

  function blankDesign() {
    return {
      format: 'image-square', template: 'sale',
      headline: 'BIG SALE', sub: 'Up to 50% off everything. This weekend only.',
      cta: 'Shop now', brand: 'My Business',
      gradient: 'sunset', pattern: 'none', font: 'bold', layout: 'center',
      textColor: '#ffffff', accentColor: '#ffffff',
      imageKey: null, // IndexedDB key when the user uploads a photo
      imagePrompt: '', // the "Imagine it" words — part of the draft, so a reload keeps them
      imageStyle: 'photo', // AI image style id — also draft state, never a loose variable
      preset: null, // platform preset id that picked this format; null = picked directly
      voiceTakeId: null, music: false,
      // video animation + audio (round Dec 4)
      animType: 'rise', animSpeed: 1, animEntrance: 'normal',
      musicVol: 0.5, voiceVol: 1, voiceOffset: 0, voiceTrim: 0,
      fileName: '', // custom export filename base; empty = headline slug
    };
  }
  function applyTemplate(design, templateId) {
    const t = getTemplate(templateId);
    return { ...design, template: t.id, headline: t.headline, sub: t.sub, cta: t.cta, gradient: t.gradient, font: t.font };
  }

  return {
    FORMATS, getFormat, isVideoFormat,
    PLATFORM_PRESETS, getPlatformPreset,
    TEMPLATES, getTemplate,
    GRADIENTS, getGradient, PATTERNS, getPattern,
    FONTS, getFont, LAYOUTS, getLayout,
    clamp, slugify, exportFileName, formatClock,
    ANIMATION_TYPES, ANIMATION_SPEEDS, ANIMATION_ENTRANCES,
    getAnimationType, getEntrance,
    videoKeyframes, easeOutCubic, kenBurnsAt, animSlides, layoutZones,
    clampVolume, voicePlayWindow,
    formatBytes, exportProgress, pickVideoMime, pickMp4Mime,
    sanitizeFileName, exportFileNameCustom,
    ZOOM_LEVELS, getZoom, zoomWidthPct,
    historyNew, historyPush, historyUndo, historyRedo,
    historySerialize, historyRestore,
    hexLuminance, contrastRatio, isLightGradient, textShadowFor,
    validateDesign, VOICE_MAX_SECONDS, voiceOverLimit,
    IMAGE_STYLES, getImageStyle, aspectForFormat, buildImagePrompt,
    truncateToWords, buildVoiceScript, voiceScriptKey,
    wrapLines, fitLines, swipeDirection, isDragEndClick,
    blankDesign, applyTemplate,
  };
})();

if (typeof module !== 'undefined' && module.exports) module.exports = AdLib;
if (typeof window !== 'undefined') window.AdLib = AdLib; // top-level const is NOT on window
