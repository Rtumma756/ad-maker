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
  // Video animation keyframes as fractions of the total duration.
  function videoKeyframes(seconds) {
    return {
      headlineIn: 0.0, headlineDone: 0.18,
      subIn: 0.18, subDone: 0.5,
      ctaIn: 0.55, ctaDone: 0.8,
      holdAt: 0.85, end: 1.0,
      duration: seconds,
    };
  }
  // easeOutCubic, pure — used by the canvas animation
  function easeOutCubic(t) { return 1 - Math.pow(1 - clamp(t, 0, 1), 3); }
  // Ken Burns: slow zoom + drift over the video. Returns scale and offsets (fractions of W/H).
  function kenBurnsAt(progress) {
    const p = clamp(progress, 0, 1);
    return { scale: 1 + 0.08 * p, dx: -0.02 * p, dy: -0.015 * p };
  }
  // Text-block zones as fractions of canvas W/H for a layout.
  // Returns { brand, headline, sub, cta } each { x, y, w, align } (y = top of block).
  function layoutZones(formatId, layoutId) {
    const f = getFormat(formatId);
    const portrait = f.h >= f.w;
    const pad = portrait ? 0.07 : 0.06;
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
  const IMAGE_STYLES = [
    { id: 'photo', name: 'Photo', line: 'Photorealistic photograph, natural light, sharp detail.' },
    { id: 'illustration', name: 'Illustration', line: 'Flat modern illustration, clean shapes, bold colours.' },
    { id: 'minimal', name: 'Minimal', line: 'Minimal composition, lots of empty space, soft tones, one subject.' },
    { id: 'bold', name: 'Bold', line: 'Bold high-contrast advertising shot, vivid colour, dramatic light.' },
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
  function buildImagePrompt(userPrompt, styleId) {
    const style = getImageStyle(styleId);
    return `${style.line} Advertisement background visual: ${String(userPrompt || '').trim()}. ` +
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
      voiceTakeId: null, music: false,
    };
  }
  function applyTemplate(design, templateId) {
    const t = getTemplate(templateId);
    return { ...design, template: t.id, headline: t.headline, sub: t.sub, cta: t.cta, gradient: t.gradient, font: t.font };
  }

  return {
    FORMATS, getFormat, isVideoFormat,
    TEMPLATES, getTemplate,
    GRADIENTS, getGradient, PATTERNS, getPattern,
    FONTS, getFont, LAYOUTS, getLayout,
    clamp, slugify, exportFileName, formatClock,
    videoKeyframes, easeOutCubic, kenBurnsAt, layoutZones,
    validateDesign, VOICE_MAX_SECONDS, voiceOverLimit,
    IMAGE_STYLES, getImageStyle, aspectForFormat, buildImagePrompt,
    truncateToWords, buildVoiceScript, voiceScriptKey,
    wrapLines, fitLines, swipeDirection, isDragEndClick,
    blankDesign, applyTemplate,
  };
})();

if (typeof module !== 'undefined' && module.exports) module.exports = AdLib;
if (typeof window !== 'undefined') window.AdLib = AdLib; // top-level const is NOT on window
