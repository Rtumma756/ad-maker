/* AdMaker node regression — pure-logic checks on lib.js.
   Run: node tests/regression.mjs  (exit 0 = green) */
import AdLib from '../lib.js';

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
check('4 image styles', AdLib.IMAGE_STYLES.length === 4);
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

console.log(`\n${count - failures}/${count} passed`);
process.exit(failures ? 1 : 0);
