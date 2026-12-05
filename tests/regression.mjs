/* AdMaker node regression — pure-logic checks on lib.js.
   Run: node tests/regression.mjs  (exit 0 = green) */
import AdLib from '../lib.js';
import { Pure as CloudPure } from '../cloud.js';

let failures = 0, count = 0;
function check(name, ok, extra = '') {
  count++;
  console.log((ok ? '  PASS ' : '  FAIL ') + name + (extra ? ' — ' + extra : ''));
  if (!ok) failures++;
}

// ---- formats ----
check('6 formats', AdLib.FORMATS.length === 6);
const sq = AdLib.getFormat('image-square');
check('square is 1080x1080', sq.w === 1080 && sq.h === 1080);
check('story is 1080x1920', AdLib.getFormat('image-story').w === 1080 && AdLib.getFormat('image-story').h === 1920);
check('landscape is 1920x1080', AdLib.getFormat('image-landscape').w === 1920 && AdLib.getFormat('image-landscape').h === 1080);
check('poster is 1080x1350 portrait', AdLib.getFormat('poster').w === 1080 && AdLib.getFormat('poster').h === 1350);
check('video-15 is 720x1280, 15s', AdLib.getFormat('video-15').w === 720 && AdLib.getFormat('video-15').h === 1280 && AdLib.getFormat('video-15').seconds === 15);
check('video-30 is 1280x720, 30s', AdLib.getFormat('video-30').w === 1280 && AdLib.getFormat('video-30').h === 720 && AdLib.getFormat('video-30').seconds === 30);
check('unknown format falls back to square', AdLib.getFormat('nope').id === 'image-square');
check('video-15 is video, square is not', AdLib.isVideoFormat('video-15') && !AdLib.isVideoFormat('image-square'));

// ---- templates ----
check('6 templates', AdLib.TEMPLATES.length === 6);
for (const t of AdLib.TEMPLATES) {
  check(`template ${t.id} has headline/sub/cta/gradient/font`,
    !!t.headline && !!t.sub && !!t.cta && !!AdLib.getGradient(t.gradient) && !!AdLib.getFont(t.font));
}
const applied = AdLib.applyTemplate(AdLib.blankDesign(), 'hiring');
check('applyTemplate hiring sets fields', applied.headline === 'Join our team' && applied.cta === 'Apply now' && applied.template === 'hiring');

// ---- backgrounds / fonts / layouts ----
check('8 gradients', AdLib.GRADIENTS.length === 8);
check('5 patterns incl none', AdLib.PATTERNS.length === 5 && AdLib.getPattern('dots').id === 'dots');
check('4 fonts', AdLib.FONTS.length === 4);
check('3 layouts', AdLib.LAYOUTS.length === 3);
check('unknown gradient falls back', AdLib.getGradient('nope').id === 'sunset');

// ---- helpers ----
check('slugify', AdLib.slugify('BIG SALE! 50% off') === 'big-sale-50-off');
const fn = AdLib.exportFileName({ headline: 'Summer Sale', format: 'image-square' }, 'png');
check('export filename has slug + format + .png', fn.startsWith('summer-sale-image-square-') && fn.endsWith('.png'), fn);
check('formatClock 0', AdLib.formatClock(0) === '0:00');
check('formatClock 65', AdLib.formatClock(65) === '1:05');
check('formatClock 120', AdLib.formatClock(120) === '2:00');
check('formatClock caps negatives', AdLib.formatClock(-5) === '0:00');

const kf = AdLib.videoKeyframes(15);
check('keyframes ordered', kf.headlineIn === 0 && kf.headlineDone < kf.subIn + 0.01 && kf.subDone < kf.ctaIn + 0.01 && kf.ctaDone <= kf.holdAt && kf.holdAt < 1 && kf.duration === 15);
check('easeOutCubic endpoints', AdLib.easeOutCubic(0) === 0 && AdLib.easeOutCubic(1) === 1);
check('easeOutCubic mid > linear', AdLib.easeOutCubic(0.5) > 0.5);
const kb0 = AdLib.kenBurnsAt(0), kb1 = AdLib.kenBurnsAt(1);
check('ken burns starts at scale 1', kb0.scale === 1);
check('ken burns zooms to 1.08', Math.abs(kb1.scale - 1.08) < 1e-9);
check('ken burns clamps', AdLib.kenBurnsAt(2).scale === kb1.scale);

for (const layout of ['top', 'center', 'bottom']) {
  const z = AdLib.layoutZones('image-square', layout);
  const inRange = Object.values(z).every((r) => r.x >= 0 && r.x <= 1 && r.y >= 0 && r.y <= 1 && r.w > 0 && r.w <= 1);
  check(`layoutZones ${layout} in range`, inRange);
}
const zt = AdLib.layoutZones('image-square', 'top'), zb = AdLib.layoutZones('image-square', 'bottom');
check('top layout headline above bottom layout headline', zt.headline.y < zb.headline.y);
check('top layout cta below headline', zt.cta.y > zt.headline.y);

// ---- validation ----
check('blank design validates', AdLib.validateDesign(AdLib.blankDesign()).length === 0);
check('empty headline flagged', AdLib.validateDesign({ ...AdLib.blankDesign(), headline: '  ' }).includes('Add a headline'));
check('long headline flagged', AdLib.validateDesign({ ...AdLib.blankDesign(), headline: 'x'.repeat(61) }).length === 1);
check('long cta flagged', AdLib.validateDesign({ ...AdLib.blankDesign(), cta: 'x'.repeat(25) }).length === 1);
check('voice cap 120s', AdLib.VOICE_MAX_SECONDS === 120 && !AdLib.voiceOverLimit(119) && AdLib.voiceOverLimit(120));

// ---- AI helpers ----
check('6 image styles', AdLib.IMAGE_STYLES.length === 6);
check('unknown style falls back to photo', AdLib.getImageStyle('nope').id === 'photo');
check('aspect square 1:1', AdLib.aspectForFormat('image-square') === '1:1');
check('aspect story 9:16', AdLib.aspectForFormat('image-story') === '9:16');
check('aspect landscape 16:9', AdLib.aspectForFormat('image-landscape') === '16:9');
check('aspect poster 4:5', AdLib.aspectForFormat('poster') === '4:5');
check('aspect video-15 9:16', AdLib.aspectForFormat('video-15') === '9:16');
check('aspect video-30 16:9', AdLib.aspectForFormat('video-30') === '16:9');
const ip = AdLib.buildImagePrompt('a coffee shop', 'photo');
check('image prompt includes style + user words + no-text rule',
  ip.includes('Photorealistic') && ip.includes('a coffee shop') && ip.includes('No text'));
check('image prompt keeps user words under cap', AdLib.buildImagePrompt('x'.repeat(600), 'bold').length < 900);
check('truncateToWords short text unchanged', AdLib.truncateToWords('hello world', 200) === 'hello world');
check('truncateToWords cuts at word boundary', AdLib.truncateToWords('one two three four five', 12) === 'one two');
const script = AdLib.buildVoiceScript({ headline: 'BIG SALE', sub: 'Up to 50% off everything this weekend only.' });
check('voice script joins headline + sub', script.startsWith('BIG SALE. Up to 50%'));
check('voice script capped at 200', AdLib.buildVoiceScript({ headline: 'x'.repeat(100), sub: 'y'.repeat(150) }).length <= 200);
const launchScript = AdLib.buildVoiceScript(AdLib.applyTemplate(AdLib.blankDesign(), 'launch'));
check('voice script derives from launch template, not sale',
  launchScript.includes('Something new is here') && !launchScript.includes('BIG SALE') && !launchScript.includes('50% off'));
// The voiceover placeholder is derived from the same script: for EVERY
// template the derived copy must be that template's own words, never
// another template's (a stale Sale placeholder used to sit under a launch ad).
for (const t of AdLib.TEMPLATES) {
  const s = AdLib.buildVoiceScript(AdLib.applyTemplate(AdLib.blankDesign(), t.id));
  const otherHeadline = AdLib.TEMPLATES.some((o) => o.id !== t.id && s.includes(o.headline));
  check(`voice script for ${t.id} is its own copy (placeholder source)`,
    s.includes(t.headline) && !otherHeadline, s);
}
// The voiceover box must re-derive when the ad/format/template changes.
const saleDesign = AdLib.applyTemplate(AdLib.blankDesign(), 'sale');
const launchDesign = AdLib.applyTemplate(AdLib.blankDesign(), 'launch');
const keyA = AdLib.voiceScriptKey(null, saleDesign);
check('voice script key stable when nothing changes', AdLib.voiceScriptKey(null, saleDesign) === keyA);
check('voice script key changes on template change', AdLib.voiceScriptKey(null, launchDesign) !== keyA);
check('voice script key changes on format change',
  AdLib.voiceScriptKey(null, { ...saleDesign, format: 'video-15' }) !== keyA);
check('voice script key changes on headline change',
  AdLib.voiceScriptKey(null, { ...saleDesign, headline: 'MEGA SALE' }) !== keyA);
check('voice script key changes on sub change',
  AdLib.voiceScriptKey(null, { ...saleDesign, sub: 'New words here.' }) !== keyA);
check('voice script key changes when editing a different ad',
  AdLib.voiceScriptKey('seed-1', saleDesign) !== keyA);

// ---- canvas text fitting (bug 1: subtext vanished from previews) ----
// Fake 2d context: width scales with character count only.
function fakeCtx() {
  return { font: '', measureText(t) { return { width: t.length * 6 }; } };
}
check('wrapLines splits on width', AdLib.wrapLines(fakeCtx(), 'one two three four', 30).join('|') === 'one|two|three|four');
check('wrapLines keeps a single long word', AdLib.wrapLines(fakeCtx(), 'supercalifragilistic', 10).length === 1);
const sub17 = AdLib.fitLines(fakeCtx(), 'Up to 50% off everything. This weekend only.', 372, 3, 17, { family: 'Arial' });
check('fitLines renders subtext at 17px start size (poster preview)', sub17.lines.length > 0 && sub17.lines.join(' ').includes('Up to 50%'), JSON.stringify(sub17));
const sub10 = AdLib.fitLines(fakeCtx(), 'Up to 50% off everything. This weekend only.', 475, 3, 10, { family: 'Arial' });
check('fitLines renders subtext at 10px start size (landscape preview)', sub10.lines.length > 0 && sub10.size >= 10);
const longFit = AdLib.fitLines(fakeCtx(), 'word '.repeat(60).trim(), 60, 3, 40, { family: 'Arial' });
check('fitLines shrinks long text to max 3 lines, never below 10px',
  longFit.lines.length === 3 && longFit.size >= 10 && longFit.size < 40, JSON.stringify(longFit));
check('fitLines empty text gives no lines', AdLib.fitLines(fakeCtx(), '', 300, 3, 20, { family: 'Arial' }).lines.length === 0);

// ---- swipe helpers (bug 3) ----
check('swipeDirection left', AdLib.swipeDirection(-120, 0) === -1);
check('swipeDirection right', AdLib.swipeDirection(120, 5) === 1);
check('swipeDirection ignores short drags', AdLib.swipeDirection(40, 0) === 0);
check('swipeDirection ignores mostly-vertical drags', AdLib.swipeDirection(100, 90) === 0 && AdLib.swipeDirection(0, -100) === 0);
check('swipeDirection needs a clear horizontal majority', AdLib.swipeDirection(60, 45) === 0);
check('drag-end click far from start is a drag click', AdLib.isDragEndClick(100, 200, 300, 200) === true);
check('tap click near its start is not a drag click', AdLib.isDragEndClick(100, 200, 103, 202) === false);
check('drag-end click threshold is 30px', AdLib.isDragEndClick(0, 0, 30, 0) === false && AdLib.isDragEndClick(0, 0, 31, 0) === true);

// ---- improvement round, Dec 4 ----
// platform presets
check('7 platform presets', AdLib.PLATFORM_PRESETS.length === 7);
for (const p of AdLib.PLATFORM_PRESETS) {
  check(`preset ${p.id} maps to a real format`, !!AdLib.FORMATS.find((f) => f.id === p.format));
}
check('preset instagram post is square', AdLib.getPlatformPreset('ig-post').format === 'image-square');
check('preset tiktok is 15s vertical video', AdLib.getPlatformPreset('tiktok').format === 'video-15');
check('preset linkedin is landscape', AdLib.getPlatformPreset('linkedin').format === 'image-landscape');
check('preset facebook is 4:5 poster', AdLib.getPlatformPreset('facebook').format === 'poster');
check('unknown preset returns null', AdLib.getPlatformPreset('nope') === null);

// style tuning: 6 styles, richer descriptors, prompt text per preset
check('6 image styles', AdLib.IMAGE_STYLES.length === 6);
for (const s of AdLib.IMAGE_STYLES) {
  check(`style ${s.id} line is a rich descriptor (>60 chars)`, s.line.length > 60, s.line);
  const p = AdLib.buildImagePrompt('a coffee shop', s.id);
  check(`style ${s.id} prompt keeps the no-text rule`, p.includes('No text') && p.includes('a coffee shop'));
}
check('photo style mentions lens + depth of field',
  AdLib.getImageStyle('photo').line.includes('50mm') && AdLib.getImageStyle('photo').line.includes('depth of field'));
check('premium style is luxury editorial',
  AdLib.getImageStyle('premium').line.includes('Luxury') && AdLib.getImageStyle('premium').line.includes('gold'));
check('vibrant style is social + saturated',
  AdLib.getImageStyle('vibrant').line.includes('social-media') && AdLib.getImageStyle('vibrant').line.includes('saturated'));
check('minimal style keeps one hero subject + negative space',
  AdLib.getImageStyle('minimal').line.includes('one hero subject') && AdLib.getImageStyle('minimal').line.includes('negative space'));

// animation options
check('3 animation types', AdLib.ANIMATION_TYPES.length === 3);
check('animation speeds', AdLib.ANIMATION_SPEEDS.join(',') === '0.5,1,1.5,2');
check('unknown animation type falls back to rise', AdLib.getAnimationType('nope').id === 'rise');
for (const speed of AdLib.ANIMATION_SPEEDS) {
  for (const ent of AdLib.ANIMATION_ENTRANCES) {
    const k = AdLib.videoKeyframes(15, { speed, entrance: ent.id });
    check(`keyframes ordered at ${speed}x/${ent.id}`,
      k.headlineIn === 0 && k.headlineDone <= k.subIn && k.subIn <= k.subDone && k.subDone <= k.ctaIn && k.ctaIn <= k.ctaDone && k.ctaDone <= k.holdAt && k.holdAt < 1 && k.duration === 15,
      JSON.stringify(k));
  }
}
check('keyframes default = 1x normal', JSON.stringify(AdLib.videoKeyframes(15)) === JSON.stringify(AdLib.videoKeyframes(15, { speed: 1, entrance: 'normal' })));
check('2x speed finishes entrances earlier', AdLib.videoKeyframes(15, { speed: 2 }).ctaDone < AdLib.videoKeyframes(15, { speed: 1 }).ctaDone);
check('late entrance delays the sub', AdLib.videoKeyframes(15, { entrance: 'late' }).subIn > AdLib.videoKeyframes(15, { entrance: 'early' }).subIn);
const kbRise = AdLib.kenBurnsAt(1, 'rise'), kbZoom = AdLib.kenBurnsAt(1, 'zoom'), kbFade = AdLib.kenBurnsAt(1, 'fade');
check('zoom zooms more than rise, fade has no motion',
  kbZoom.scale > kbRise.scale && kbRise.scale > 1 && kbFade.scale === 1 && kbFade.dx === 0);
check('only rise slides text', AdLib.animSlides('rise') && !AdLib.animSlides('fade') && !AdLib.animSlides('zoom'));

// audio controls
check('clampVolume clamps', AdLib.clampVolume(1.5) === 1 && AdLib.clampVolume(-0.2) === 0 && AdLib.clampVolume(0.5) === 0.5);
const win1 = AdLib.voicePlayWindow(10, 0, 0, 15);
check('voice window no offset/trim', win1.startAt === 0 && win1.skip === 0 && win1.playFor === 10, JSON.stringify(win1));
const win2 = AdLib.voicePlayWindow(10, 2, 1, 15);
check('voice window offset 2 + trim 1', win2.startAt === 2 && win2.skip === 1 && win2.playFor === 9, JSON.stringify(win2));
const win3 = AdLib.voicePlayWindow(4, 14, 0, 15);
check('voice window never runs past the video end', win3.playFor === 1 && win3.startAt === 14, JSON.stringify(win3));
const win4 = AdLib.voicePlayWindow(3, 0, 5, 15);
check('voice window trims to the take length', win4.skip === 3 && win4.playFor === 0, JSON.stringify(win4));

// export helpers
check('formatBytes bytes', AdLib.formatBytes(512) === '512 B' && AdLib.formatBytes(0) === '0 B');
check('formatBytes KB', AdLib.formatBytes(2048) === '2.0 KB');
check('formatBytes MB', AdLib.formatBytes(2306867) === '2.2 MB');
const ep0 = AdLib.exportProgress(0, 15);
check('export progress start', ep0.pct === 0 && ep0.remaining === 15, JSON.stringify(ep0));
const epHalf = AdLib.exportProgress(7.5, 15);
check('export progress half', epHalf.pct === 50 && epHalf.remaining === 8, JSON.stringify(epHalf));
const epDone = AdLib.exportProgress(15, 15);
check('export progress done', epDone.pct === 100 && epDone.remaining === 0, JSON.stringify(epDone));
const never = () => false, always = () => true;
check('pickVideoMime takes the first supported', AdLib.pickVideoMime(['video/webm;codecs=vp9,opus', 'video/webm'], (m) => m === 'video/webm') === 'video/webm');
check('pickVideoMime falls back to empty mime', AdLib.pickVideoMime(['video/webm'], never) === '');
check('pickMp4Mime returns video/mp4 when supported', AdLib.pickMp4Mime(always) === 'video/mp4');
check('pickMp4Mime returns null when not supported', AdLib.pickMp4Mime(never) === null);
check('sanitizeFileName', AdLib.sanitizeFileName('My Launch Ad! 2026') === 'my-launch-ad-2026');
check('sanitizeFileName empty falls back', AdLib.sanitizeFileName('!!!') === 'ad');
const customFn = AdLib.exportFileNameCustom({ headline: 'BIG SALE', format: 'image-square' }, 'png', 'my-launch-ad');
check('custom filename wins', customFn.startsWith('my-launch-ad-image-square-') && customFn.endsWith('.png'), customFn);
const autoFn = AdLib.exportFileNameCustom({ headline: 'BIG SALE', format: 'image-square' }, 'png', '   ');
check('blank custom name falls back to headline slug', autoFn.startsWith('big-sale-image-square-'), autoFn);

// preview zoom
check('4 zoom levels', AdLib.ZOOM_LEVELS.length === 4);
check('zoom widths', AdLib.zoomWidthPct('fit') === 100 && AdLib.zoomWidthPct('50') === 50 && AdLib.zoomWidthPct('75') === 75 && AdLib.zoomWidthPct('100') === 100);
check('unknown zoom falls back to fit', AdLib.getZoom('nope').id === 'fit');

// undo / redo
const h0 = AdLib.historyNew('A');
const h1 = AdLib.historyPush(h0, 'B');
const h2 = AdLib.historyPush(h1, 'C');
check('history push advances present', h2.present === 'C' && h2.past.length === 2);
check('history push of the same snapshot is a no-op', AdLib.historyPush(h2, 'C') === h2);
const hu = AdLib.historyUndo(h2);
check('history undo steps back', hu.present === 'B' && hu.future[0] === 'C');
const hr = AdLib.historyRedo(hu);
check('history redo steps forward', hr.present === 'C' && hr.future.length === 0);
check('history undo at the start is a no-op', AdLib.historyUndo(h0) === h0);
check('history redo at the end is a no-op', AdLib.historyRedo(h2) === h2);
const h3 = AdLib.historyPush(AdLib.historyUndo(h2), 'D');
check('history push after undo drops the future', h3.future.length === 0 && h3.present === 'D');

// colour contrast + template quality
check('luminance white 1 black 0', AdLib.hexLuminance('#ffffff') === 1 && AdLib.hexLuminance('#000000') === 0);
check('contrast white on black is 21', Math.abs(AdLib.contrastRatio('#ffffff', '#000000') - 21) < 0.01);
check('muted text contrast vs background is >= 7:1',
  AdLib.contrastRatio('#c3c7de', '#0f1220') >= 7, String(AdLib.contrastRatio('#c3c7de', '#0f1220').toFixed(2)));
check('amber gradient is light, midnight is not',
  AdLib.isLightGradient(AdLib.getGradient('amber')) && !AdLib.isLightGradient(AdLib.getGradient('midnight')));
check('white on amber is poor without a shadow',
  AdLib.contrastRatio('#ffffff', '#ffd200') < 2.5, String(AdLib.contrastRatio('#ffffff', '#ffd200').toFixed(2)));
const amberDesign = { ...AdLib.blankDesign(), gradient: 'amber' };
const darkDesign = { ...AdLib.blankDesign(), gradient: 'midnight' };
check('text shadow for light gradient, none for dark',
  !!AdLib.textShadowFor(amberDesign, false) && AdLib.textShadowFor(darkDesign, false) === null);
check('no text shadow over a photo (dark overlay already there)',
  AdLib.textShadowFor(amberDesign, true) === null);
// safe-area + ordering for every format x layout
for (const f of AdLib.FORMATS) {
  for (const l of AdLib.LAYOUTS) {
    const z = AdLib.layoutZones(f.id, l.id);
    const ok = z.brand.y <= 0.08 && z.cta.y <= 0.92 && z.headline.y < z.sub.y && z.sub.y < z.cta.y
      && Object.values(z).every((r) => r.x >= 0 && r.x <= 1 && r.w > 0 && r.w <= 0.86);
    check(`layout zones safe for ${f.id}/${l.id}`, ok, JSON.stringify(z));
  }
}
// new draft defaults
const bd = AdLib.blankDesign();
check('draft defaults: animation + audio + filename',
  bd.animType === 'rise' && bd.animSpeed === 1 && bd.animEntrance === 'normal'
  && bd.musicVol === 0.5 && bd.voiceVol === 1 && bd.voiceOffset === 0 && bd.voiceTrim === 0 && bd.fileName === '');
// Fix round Dec 4: the draft owns the prompt, the image style and the
// preset id — all three used to live outside the draft (or nowhere) and
// were silently lost on reload.
check('draft defaults: prompt + style + preset are draft state',
  bd.imagePrompt === '' && bd.imageStyle === 'photo' && bd.preset === null);
// History survives a reload: serialize + restore round-trips, and corrupt
// stored values fall back to a fresh history instead of throwing.
const sA = JSON.stringify({ headline: 'A' }), sB = JSON.stringify({ headline: 'B' }), sC = JSON.stringify({ headline: 'C' });
const hs = AdLib.historySerialize(AdLib.historyPush(AdLib.historyPush(AdLib.historyNew(sA), sB), sC));
check('history serializes past/present/future', hs.present === sC && hs.past.length === 2 && hs.future.length === 0);
const hr2 = AdLib.historyRestore(JSON.parse(JSON.stringify(hs)), sC);
check('history restores the stored chain', hr2.present === sC && hr2.past.length === 2);
const hu2 = AdLib.historyUndo(hr2);
check('restored history undoes', hu2.present === sB && AdLib.historyRedo(hu2).present === sC);
check('history restore falls back on garbage', AdLib.historyRestore(null, 'X').present === 'X');
check('history restore falls back on a bad snapshot', AdLib.historyRestore({ past: [], present: '{nope', future: [] }, 'X').present === 'X');
// Motion speed is animation-only by design: 0.5x stretches the entrances,
// it never changes the video length (a 15s format stays 15s).
const kfSlow = AdLib.videoKeyframes(15, { speed: 0.5 });
const kfFast = AdLib.videoKeyframes(15, { speed: 1 });
check('0.5x motion speed stretches entrances vs 1x', kfSlow.headlineDone > kfFast.headlineDone && kfSlow.ctaDone >= kfFast.ctaDone);
check('2x motion speed compresses entrances vs 1x', AdLib.videoKeyframes(15, { speed: 2 }).headlineDone < kfFast.headlineDone);

// Cloud store (cloud.js) — pure helpers only; the networked client is
// covered by the e2e fallback checks (local-only when /api/config 404s).
check('sync code is 8 chars from the unambiguous alphabet',
  /^[ABCDEFGHJKMNPQRSTUVWXYZ23456789]{8}$/.test(CloudPure.makeCode()));
const codes = new Set(Array.from({ length: 200 }, () => CloudPure.makeCode()));
check('sync codes vary (200 draws, no repeats of the same code twice in a row)',
  codes.size > 190);
check('storage path is <device>/<ad>.<ext>',
  CloudPure.storagePath('dev-abc', 'ad-123', 'jpg') === 'dev-abc/ad-123.jpg'
  && CloudPure.storagePath('dev-abc', 'ad-123', 'png') === 'dev-abc/ad-123.png');
check('seed ids are recognised, real ads are not',
  CloudPure.isSeedId('seed-1') && !CloudPure.isSeedId('ad-123') && !CloudPure.isSeedId('cloud-abc'));
check('image ext/mime parsed from data URL',
  CloudPure.extFromDataUrl('data:image/png;base64,AAA') === 'png'
  && CloudPure.extFromDataUrl('data:image/jpeg;base64,AAA') === 'jpg'
  && CloudPure.extFromDataUrl('data:image/webp;base64,AAA') === 'webp'
  && CloudPure.mimeFromDataUrl('data:image/png;base64,AAA') === 'image/png'
  && CloudPure.extFromDataUrl('garbage') === 'jpg');

// Auth (cloud.js) — pure helpers only; the networked client is covered
// by the e2e checks (account box renders, magic link degrades cleanly
// when /api/config 404s).
check('email validation for the magic-link field',
  CloudPure.isValidEmail('rakesh@example.com')
  && CloudPure.isValidEmail('a.b+tag@sub.domain.co')
  && !CloudPure.isValidEmail('not-an-email')
  && !CloudPure.isValidEmail('a@b')
  && !CloudPure.isValidEmail('')
  && !CloudPure.isValidEmail(null));
check('storage owner prefix is the account id when signed in, device id when not',
  CloudPure.ownerPrefix({ id: 'user-123' }, 'dev-abc') === 'user-123'
  && CloudPure.ownerPrefix(null, 'dev-abc') === 'dev-abc'
  && CloudPure.ownerPrefix(undefined, 'dev-abc') === 'dev-abc');
check('PKCE verifier is 64 chars from the unreserved alphabet',
  /^[A-Za-z0-9\-._~]{64}$/.test(CloudPure.pkceVerifier()));
check('base64url strips padding and swaps + /',
  CloudPure.base64url(new Uint8Array([104, 101, 108, 108, 111])) === 'aGVsbG8'
  && CloudPure.base64url(new Uint8Array([255, 255, 255])) === '____'
  && CloudPure.base64url(new Uint8Array([251, 255])) === '-_8');
check('auth URL cleaning strips magic-link params and keeps the rest',
  CloudPure.cleanAuthUrl('https://ad-maker-rtumma756.vercel.app/?code=abc123')
    === 'https://ad-maker-rtumma756.vercel.app/'
  && CloudPure.cleanAuthUrl('https://ad-maker-rtumma756.vercel.app/?code=abc#access_token=xyz')
    === 'https://ad-maker-rtumma756.vercel.app/'
  && CloudPure.cleanAuthUrl('https://ad-maker-rtumma756.vercel.app/?foo=bar')
    === 'https://ad-maker-rtumma756.vercel.app/?foo=bar'
  && CloudPure.hasAuthParams('https://x/?code=abc')
  && CloudPure.hasAuthParams('https://x/#access_token=abc')
  && !CloudPure.hasAuthParams('https://x/?foo=bar'));

console.log(`\n${count - failures}/${count} passed`);
process.exit(failures ? 1 : 0);
