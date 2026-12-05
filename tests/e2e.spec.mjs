/* AdMaker end-to-end UAT — Playwright, headless Chromium, 390px viewport.
   Drives the real user flows: image ad, poster, video ad with voiceover + music,
   PNG export sizes, video export with audio, saved ads, reset demo, swipe.
   Run: node tests/e2e.spec.mjs  (exit 0 = green)
   Needs playwright — reuses the CRM checkout: NODE_PATH=~/workspace/crm/node_modules */
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';

const DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const PORT = 8933;
const MIME = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css' };

const server = http.createServer((req, res) => {
  // /api calls have no backend here — answer 404, but slowly, so the
  // generation loading state is observable for a moment.
  if (req.url.startsWith('/api/')) {
    setTimeout(() => { res.writeHead(404); res.end(); }, 1200);
    return;
  }
  const p = path.join(DIR, req.url === '/' ? 'index.html' : decodeURIComponent(req.url.split('?')[0]));
  if (!p.startsWith(DIR) || !fs.existsSync(p) || fs.statSync(p).isDirectory()) { res.writeHead(404); return res.end(); }
  res.writeHead(200, { 'Content-Type': MIME[path.extname(p)] || 'application/octet-stream' });
  fs.createReadStream(p).pipe(res);
});

let failures = 0, count = 0;
function check(name, ok, extra = '') {
  count++;
  console.log((ok ? '  PASS ' : '  FAIL ') + name + (extra ? ' — ' + extra : ''));
  if (!ok) failures++;
}

async function touchSwipe(pg, x0, y0, x1, y1) {
  const cdp = await pg.context().newCDPSession(pg);
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: x0, y: y0, id: 1 }] });
  const steps = 8;
  for (let i = 1; i <= steps; i++) {
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: x0 + ((x1 - x0) * i) / steps, y: y0 + ((y1 - y0) * i) / steps, id: 1 }] });
  }
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
}
async function mouseSwipe(pg, x0, y0, x1, y1) {
  await pg.mouse.move(x0, y0);
  await pg.mouse.down();
  await pg.mouse.move(x1, y1, { steps: 10 });
  await pg.mouse.up();
}
function pngSize(buf) {
  // PNG IHDR: width/height are big-endian uint32 at offsets 16/20.
  if (buf.length < 24 || buf.toString('ascii', 1, 4) !== 'PNG') return null;
  return { w: buf.readUInt32BE(16), h: buf.readUInt32BE(20) };
}
async function canvasNonBlank(pg, sel) {
  return pg.evaluate((s) => {
    const c = document.querySelector(s);
    const ctx = c.getContext('2d');
    const d = ctx.getImageData(0, 0, c.width, c.height).data;
    const seen = new Set();
    for (let i = 0; i < d.length; i += 4013) seen.add((d[i] << 16) | (d[i + 1] << 8) | d[i + 2]);
    return seen.size > 4;
  }, sel);
}
// Near-white pixel count over a whole canvas (text is white on coloured
// gradients, so clearing the subtext drops this count by its pixels).
async function canvasWhiteTotal(pg, sel) {
  return pg.evaluate((s) => {
    const c = document.querySelector(s);
    const ctx = c.getContext('2d');
    const d = ctx.getImageData(0, 0, c.width, c.height).data;
    let n = 0;
    for (let i = 0; i < d.length; i += 4) if (d[i] > 235 && d[i + 1] > 235 && d[i + 2] > 235) n++;
    return n;
  }, sel);
}
// Near-white pixels in a vertical band of a downloaded PNG, decoded in-page.
async function pngWhiteInBand(pg, b64, y0f, y1f) {
  return pg.evaluate(async ({ b64, y0f, y1f }) => {
    const img = new Image();
    await new Promise((res, rej) => { img.onload = res; img.onerror = rej; img.src = 'data:image/png;base64,' + b64; });
    const c = document.createElement('canvas');
    c.width = img.naturalWidth; c.height = img.naturalHeight;
    const ctx = c.getContext('2d');
    ctx.drawImage(img, 0, 0);
    const y0 = Math.floor(c.height * y0f), y1 = Math.floor(c.height * y1f);
    const d = ctx.getImageData(0, y0, c.width, y1 - y0).data;
    let n = 0;
    for (let i = 0; i < d.length; i += 4) if (d[i] > 235 && d[i + 1] > 235 && d[i + 2] > 235) n++;
    return { png: c.width + 'x' + c.height, white: n };
  }, { b64, y0f, y1f });
}
// Near-white pixels in a vertical band of one frame of a downloaded webm,
// played through in-page to the given second (no seeking — MediaRecorder
// webm has no cue index, so playback is the reliable path).
async function webmFrameWhite(pg, b64, atSec, y0f, y1f) {
  return pg.evaluate(async ({ b64, atSec, y0f, y1f }) => {
    const blob = await (await fetch('data:video/webm;base64,' + b64)).blob();
    const url = URL.createObjectURL(blob);
    const v = document.createElement('video');
    v.muted = true; v.playsInline = true; v.src = url;
    await new Promise((res, rej) => { v.onloadedmetadata = res; v.onerror = () => rej(new Error('video load error')); });
    await v.play();
    await new Promise((res) => {
      const iv = setInterval(() => { if (v.currentTime >= atSec) { clearInterval(iv); res(); } }, 100);
      setTimeout(() => { clearInterval(iv); res(); }, 20000);
    });
    v.pause();
    const c = document.createElement('canvas');
    c.width = v.videoWidth; c.height = v.videoHeight;
    const ctx = c.getContext('2d');
    ctx.drawImage(v, 0, 0);
    const y0 = Math.floor(c.height * y0f), y1 = Math.floor(c.height * y1f);
    const d = ctx.getImageData(0, y0, c.width, y1 - y0).data;
    let n = 0;
    for (let i = 0; i < d.length; i += 4) if (d[i] > 235 && d[i + 1] > 235 && d[i + 2] > 235) n++;
    URL.revokeObjectURL(url);
    return { video: c.width + 'x' + c.height, at: v.currentTime.toFixed(1), white: n };
  }, { b64, atSec, y0f, y1f });
}
async function voiceScriptValue(pg) {
  return pg.evaluate(() => document.querySelector('#f-voice-script').value);
}

await new Promise((r) => server.listen(PORT, '127.0.0.1', r));
const browser = await chromium.launch({
  channel: 'chromium',
  args: ['--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream', '--autoplay-policy=no-user-gesture-required'],
});
const page = await browser.newPage({ viewport: { width: 390, height: 844 }, acceptDownloads: true });
page.on('pageerror', (e) => { console.log('  PAGEERROR ' + e.message); failures++; });
page.on('console', (m) => { if (m.type() === 'error') console.log('  CONSOLE-ERROR ' + m.text()); });

try {
  await page.goto(`http://127.0.0.1:${PORT}/`, { waitUntil: 'networkidle' });
  await page.waitForTimeout(600);

  // 1. Home renders + no overflow + 3 seeded ads
  check('home headline shows', await page.locator('text=Make an ad in 3 steps').first().isVisible());
  check('how-it-works canvas renders', await page.locator('#howto-canvas').isVisible());
  check('how-it-works canvas animates (non-blank)', await canvasNonBlank(page, '#howto-canvas'));
  check('no horizontal overflow at 390px', await page.evaluate(() => document.documentElement.scrollWidth === 390));
  await page.waitForFunction(() => document.querySelectorAll('#ads-list .ad-card').length === 3, null, { timeout: 10000 });
  check('3 seeded ads', (await page.locator('#ads-list .ad-card').count()) === 3);
  check('ads badge shows 3', (await page.locator('#ads-count').textContent()) === '3');

  // 1b. Cloud backup degrades to local-only when /api/config is absent
  // (this local server 404s every /api call, like an unconfigured deploy).
  check('cloud status shows local-only when unconfigured',
    (await page.locator('#cloud-status').textContent()).includes('Saved on this device only.'));
  check('sync buttons present', await page.locator('#btn-sync-show').isVisible() && await page.locator('#btn-sync-enter').isVisible());
  check('cloud client loads but stays unconfigured without /api/config',
    await page.evaluate(async () => {
      await new Promise((r) => setTimeout(r, 1600)); // past the 1200ms /api 404 delay
      return !!window.AdCloud && window.AdCloud.configured === false;
    }));

  // 1c. Account area degrades cleanly when unconfigured: signed-out
  // form renders, Google button stays hidden (no provider probe runs
  // without the cloud), and the magic-link button explains instead of
  // throwing or pretending to send.
  check('account box renders signed-out when unconfigured',
    await page.locator('#account-signed-out').isVisible()
    && await page.locator('#account-signed-in').isHidden()
    && await page.locator('#auth-email').isVisible()
    && await page.locator('#btn-magic-link').isVisible());
  check('Google button hidden until a live probe says the provider is on',
    await page.locator('#btn-google').isHidden());
  await page.fill('#auth-email', 'not-an-email');
  await page.click('#btn-magic-link');
  check('magic link with a bad email says so (no throw)',
    (await page.locator('#auth-note').textContent()).includes('valid email'));
  await page.fill('#auth-email', 'test@example.com');
  await page.click('#btn-magic-link');
  check('magic link when unconfigured says sign-in needs setup',
    (await page.locator('#auth-note').textContent()).includes('needs the cloud set up'));

  // 2. Start -> step 1: 6 formats, 6 templates
  await page.click('#btn-start');
  check('step 1 active', await page.locator('#step-1.active').isVisible());
  check('6 format cards', (await page.locator('#format-grid .format-card').count()) === 6);
  check('6 template cards', (await page.locator('#template-grid .template-card').count()) === 6);

  // 3. Swipe works with pointer AND touch on the stepper
  await mouseSwipe(page, 300, 400, 180, 400);
  check('pointer swipe step 1 -> 2', await page.locator('#step-2.active').isVisible());
  await touchSwipe(page, 300, 400, 420, 400);
  check('touch swipe step 2 -> 1', await page.locator('#step-1.active').isVisible());

  // 3b. Swipe on the preview canvas (bug 3): mouse + touch, both ways.
  await page.click('[data-goto="2"]');
  let box = await page.locator('#preview-canvas').boundingBox();
  let cx = box.x + box.width / 2, cy = box.y + box.height / 2;
  await mouseSwipe(page, cx + 80, cy, cx - 80, cy);
  check('mouse drag left on preview canvas step 2 -> 3', await page.locator('#step-3.active').isVisible());
  box = await page.locator('#final-canvas').boundingBox();
  cx = box.x + box.width / 2; cy = box.y + box.height / 2;
  await touchSwipe(page, cx - 80, cy, cx + 80, cy);
  check('touch drag right on final canvas step 3 -> 2', await page.locator('#step-2.active').isVisible());
  box = await page.locator('#preview-canvas').boundingBox();
  cx = box.x + box.width / 2; cy = box.y + box.height / 2;
  await mouseSwipe(page, cx + 80, cy, cx - 80, cy);
  check('mouse drag left on preview canvas step 2 -> 3 (again)', await page.locator('#step-3.active').isVisible());
  await page.click('.step-dot[data-step="2"]');
  // A drag starting inside a text field must NOT navigate (typing is safe).
  await page.click('#f-headline');
  box = await page.locator('#f-headline').boundingBox();
  cx = box.x + box.width / 2; cy = box.y + box.height / 2;
  await mouseSwipe(page, cx, cy, cx - 120, cy);
  check('drag from inside a text field does not navigate', await page.locator('#step-2.active').isVisible());
  // A tap right after a swipe must not be eaten by the drag-end click filter.
  box = await page.locator('#preview-canvas').boundingBox();
  cx = box.x + box.width / 2; cy = box.y + box.height / 2;
  await mouseSwipe(page, cx + 80, cy, cx - 80, cy);
  check('swipe to step 3 before tap check', await page.locator('#step-3.active').isVisible());
  await page.click('.step-dot[data-step="1"]');
  check('tap on a step dot right after a swipe still works', await page.locator('#step-1.active').isVisible());

  // 4. Pick video 15s + launch template, design it
  await page.click('[data-format="video-15"]');
  await page.click('[data-template="launch"]');
  await page.click('[data-goto="2"]');
  await page.fill('#f-headline', 'Test Launch');
  await page.fill('#f-sub', 'Fresh drop, today only.');
  await page.fill('#f-cta', 'Get it now');
  await page.fill('#f-brand', 'Test Co');
  await page.click('[data-gradient="violet"]');
  await page.click('[data-font="serif"]');
  await page.click('[data-layout="bottom"]');
  await page.waitForTimeout(400);
  check('preview canvas non-blank after design', await canvasNonBlank(page, '#preview-canvas'));
  check('no design problems', (await page.locator('#design-problems').textContent()) === '');

  // 4c. Subtext renders in the preview (bug 1): clearing it must drop the
  // white-pixel count by its pixels, then refilling restores it.
  const previewWhiteWithSub = await canvasWhiteTotal(page, '#preview-canvas');
  await page.fill('#f-sub', '');
  await page.waitForTimeout(400);
  const previewWhiteNoSub = await canvasWhiteTotal(page, '#preview-canvas');
  check('preview canvas subtext visible (white pixels drop when cleared)',
    previewWhiteWithSub - previewWhiteNoSub > 100, `${previewWhiteWithSub} -> ${previewWhiteNoSub}`);
  await page.fill('#f-sub', 'Fresh drop, today only.');
  await page.waitForTimeout(400);
  check('preview canvas subtext restored after refill',
    (await canvasWhiteTotal(page, '#preview-canvas')) - previewWhiteNoSub > 100);

  // 4b. AI graceful fallback (no /api backend on the local server):
  // empty prompt asks for words; a real prompt fails cleanly and the editor keeps working.
  check('6 AI style chips', (await page.locator('#style-row .chip').count()) === 6);
  await page.click('#btn-gen-image');
  check('empty prompt asks for words', (await page.locator('#ai-image-status').textContent()).includes('Describe the picture first'));
  await page.fill('#f-prompt', 'a cozy coffee shop, latte art, warm morning light');
  await page.click('#btn-gen-image');
  await page.waitForTimeout(1500);
  check('image fallback message (no backend)', (await page.locator('#ai-image-status').textContent()).includes('Couldn’t generate that image'));
  check('editor still works after failed generation', await canvasNonBlank(page, '#preview-canvas'));
  await page.click('#btn-ai-copy');
  await page.waitForTimeout(1500);
  check('copy fallback message (no backend)', (await page.locator('#ai-copy-status').textContent()).includes('Couldn’t suggest copy'));

  // 5. Step 3: video controls + audio section visible
  await page.click('[data-goto="3"]');
  check('share/copy hidden before any export', await page.locator('#btn-share').isHidden() && await page.locator('#btn-copy-image').isHidden());
  check('video controls visible', await page.locator('#video-controls').isVisible());
  check('audio section visible', await page.locator('#audio-section').isVisible());
  check('export video button visible', await page.locator('#btn-export-video').isVisible());
  check('export PNG hidden for video', await page.locator('#btn-export-png').isHidden());
  check('voice script prefilled from headline', (await page.locator('#f-voice-script').inputValue()).includes('Test Launch'));
  await page.click('#btn-gen-voice');
  await page.waitForTimeout(1500);
  check('AI voice fallback message (no backend)', (await page.locator('#ai-voice-status').textContent()).includes('Couldn’t make that voice'));

  // 5b. Subtext renders in the final canvas (bug 1): same differential,
  // via the editor (the sub field lives on step 2).
  const finalWhiteWithSub = await canvasWhiteTotal(page, '#final-canvas');
  await page.click('.step-dot[data-step="2"]');
  await page.fill('#f-sub', '');
  await page.click('.step-dot[data-step="3"]');
  await page.waitForTimeout(400);
  const finalWhiteNoSub = await canvasWhiteTotal(page, '#final-canvas');
  check('final canvas subtext visible (white pixels drop when cleared)',
    finalWhiteWithSub - finalWhiteNoSub > 100, `${finalWhiteWithSub} -> ${finalWhiteNoSub}`);
  await page.click('.step-dot[data-step="2"]');
  await page.fill('#f-sub', 'Fresh drop, today only.');
  await page.click('.step-dot[data-step="3"]');
  await page.waitForTimeout(400);

  // 5c. Voiceover script always follows the CURRENT ad (bug 2).
  check('voice script follows current video ad', (await voiceScriptValue(page)).includes('Test Launch'));
  await page.click('.step-dot[data-step="1"]');
  await page.click('[data-format="poster"]');
  await page.click('[data-template="sale"]');
  await page.click('.step-dot[data-step="3"]');
  await page.waitForTimeout(300);
  let script = await voiceScriptValue(page);
  check('voice script re-derives after switching to poster + sale',
    script.includes('BIG SALE') && !script.includes('Test Launch'), script);
  // A manual edit survives until the ad itself changes.
  await page.evaluate(() => {
    const el = document.querySelector('#f-voice-script');
    el.value = 'My custom words here';
    el.dispatchEvent(new Event('input', { bubbles: true }));
  });
  await page.click('.step-dot[data-step="2"]');
  await page.click('.step-dot[data-step="3"]');
  await page.waitForTimeout(300);
  check('manual voice script edit kept when the ad is unchanged',
    (await voiceScriptValue(page)) === 'My custom words here');
  // Changing the template re-derives from the new ad.
  await page.click('.step-dot[data-step="1"]');
  await page.click('[data-template="event"]');
  await page.click('.step-dot[data-step="3"]');
  await page.waitForTimeout(300);
  script = await voiceScriptValue(page);
  check('voice script re-derives after template change',
    script.includes("You're invited") && !script.includes('My custom words here'), script);
  // Restore the video design for the sections below.
  await page.click('.step-dot[data-step="1"]');
  await page.click('[data-format="video-15"]');
  await page.click('[data-template="launch"]');
  await page.click('[data-goto="2"]');
  await page.fill('#f-headline', 'Test Launch');
  await page.fill('#f-sub', 'Fresh drop, today only.');
  await page.fill('#f-cta', 'Get it now');
  await page.fill('#f-brand', 'Test Co');
  await page.click('[data-gradient="violet"]');
  await page.click('[data-font="serif"]');
  await page.click('[data-layout="bottom"]');
  await page.click('[data-goto="3"]');
  await page.waitForTimeout(400);
  check('voice script restored with the video ad', (await voiceScriptValue(page)).includes('Test Launch'));

  // 6. Play preview: progress advances
  await page.click('#btn-play');
  await page.waitForTimeout(2500);
  const t1 = await page.locator('#video-time').textContent();
  check('video preview plays (time advances)', !t1.startsWith('0:00 /'), t1);
  await page.click('#btn-play'); // pause

  // 7. Voiceover: record with fake mic, stop, take appears, attach it
  await page.click('#btn-record');
  await page.waitForTimeout(2000);
  check('record timer shows', await page.locator('#record-timer').isVisible());
  await page.click('#btn-record'); // stop
  await page.waitForTimeout(800);
  check('one take listed', (await page.locator('#takes-list .take-row').count()) === 1);
  check('no record error', (await page.locator('#record-error').textContent()) === '');
  await page.click('#takes-list [data-attach]');
  check('take attached', await page.locator('#takes-list .take-row.attached').isVisible());
  await page.check('#f-music');

  // 8. Export video (15s real-time) with voiceover + music
  const dlPromise = page.waitForEvent('download', { timeout: 60000 });
  await page.click('#btn-export-video');
  // Export progress (round Dec 4): bar + % + ETA while it records.
  await page.waitForTimeout(3000);
  check('export progress visible mid-export', await page.locator('#export-progress').isVisible());
  const midPct = await page.locator('#export-pct').textContent();
  check('export progress shows a %', /^\d+%$/.test(midPct) && midPct !== '0%' && midPct !== '100%', midPct);
  check('export progress shows time left', (await page.locator('#export-eta').textContent()).includes('left'));
  const dl = await dlPromise;
  const vpath = '/tmp/admaker-test-video.webm';
  await dl.saveAs(vpath);
  const vstat = fs.statSync(vpath);
  check('video downloads as .webm', dl.suggestedFilename().endsWith('.webm'), dl.suggestedFilename());
  check('video file non-empty', vstat.size > 10000, `${vstat.size} bytes`);
  const vhead = fs.readFileSync(vpath).subarray(0, 4).toString('hex');
  check('video file is webm (EBML)', vhead === '1a45dfa3', vhead);
  check('export status reports saved', (await page.locator('#export-status').textContent()).includes('Saved video'));
  check('export toast shows filename + size', (await page.locator('#export-toast').textContent()).includes('.webm') && (await page.locator('#export-toast').textContent()).match(/KB|MB/), await page.locator('#export-toast').textContent());
  check('export progress hidden after export', await page.locator('#export-progress').isHidden());
  // 8b. Subtext is in the exported video, not just the preview (bug 1):
  // frame at 8s of 15s (sub fully faded in), sub band 0.74–0.85.
  const vframe = await webmFrameWhite(page, fs.readFileSync(vpath).toString('base64'), 8, 0.74, 0.85);
  check('exported video frame at 8s shows subtext', vframe.white > 200, JSON.stringify(vframe));

  // 9. Save video ad to My ads
  await page.click('#btn-save-ad');
  await page.waitForTimeout(300);
  check('ads badge now 4', (await page.locator('#ads-count').textContent()) === '4');

  // 10. Image ad: square + sale, PNG export is exactly 1080x1080
  await page.click('.step-dot[data-step="1"]');
  await page.click('[data-format="image-square"]');
  await page.click('[data-template="sale"]');
  await page.click('[data-goto="2"]');
  await page.click('[data-goto="3"]');
  check('export PNG visible for image', await page.locator('#btn-export-png').isVisible());
  check('video controls hidden for image', await page.locator('#video-controls').isHidden());
  const dl2 = page.waitForEvent('download', { timeout: 20000 });
  await page.click('#btn-export-png');
  const d2 = await dl2;
  const ppath = '/tmp/admaker-test-square.png';
  await d2.saveAs(ppath);
  const pbuf = fs.readFileSync(ppath);
  const psz = pngSize(pbuf);
  check('PNG downloads as .png', d2.suggestedFilename().endsWith('.png'), d2.suggestedFilename());
  check('square PNG is 1080x1080', psz && psz.w === 1080 && psz.h === 1080, JSON.stringify(psz));

  // 11. Poster PNG is exactly 1080x1350
  await page.click('.step-dot[data-step="1"]');
  await page.click('[data-format="poster"]');
  await page.click('[data-goto="2"]');
  await page.click('[data-goto="3"]');
  const dl3 = page.waitForEvent('download', { timeout: 20000 });
  await page.click('#btn-export-png');
  const d3 = await dl3;
  const ppath3 = '/tmp/admaker-test-poster.png';
  await d3.saveAs(ppath3);
  const psz3 = pngSize(fs.readFileSync(ppath3));
  check('poster PNG is 1080x1350', psz3 && psz3.w === 1080 && psz3.h === 1350, JSON.stringify(psz3));
  // 11b. Subtext is in the exported poster PNG (bug 1): sub band 0.58–0.80.
  const pngSub = await pngWhiteInBand(page, fs.readFileSync(ppath3).toString('base64'), 0.58, 0.80);
  check('exported poster PNG shows subtext', pngSub.white > 1000, JSON.stringify(pngSub));

  // 12. Save poster, then duplicate + delete in My ads
  await page.click('#btn-save-ad');
  await page.waitForTimeout(300);
  check('ads badge now 5', (await page.locator('#ads-count').textContent()) === '5');
  await page.click('#btn-my-ads');
  check('5 ads listed', (await page.locator('#ads-list .ad-card').count()) === 5);
  await page.locator('#ads-list .ad-card').first().locator('[data-dup]').click();
  check('duplicate makes 6', (await page.locator('#ads-list .ad-card').count()) === 6);
  await page.locator('#ads-list .ad-card').first().locator('[data-del]').click();
  check('delete back to 5', (await page.locator('#ads-list .ad-card').count()) === 5);

  // 13. Reset demo: first tap arms only, second tap restores the 3 seeds
  await page.click('#btn-reset-demo');
  check('reset arms (still 5 ads)', (await page.locator('#ads-list .ad-card').count()) === 5);
  check('reset button shows confirm text', (await page.locator('#btn-reset-demo').textContent()).includes('Tap again'));
  await page.click('#btn-reset-demo');
  await page.waitForTimeout(500);
  check('reset restores 3 seeded ads', (await page.locator('#ads-list .ad-card').count()) === 3);
  check('no overflow after reset', await page.evaluate(() => document.documentElement.scrollWidth === 390));

  // 14. Edit flow: open a seed ad in the editor
  await page.locator('#ads-list .ad-card').first().locator('[data-edit]').click();
  check('edit opens step 2', await page.locator('#step-2.active').isVisible());
  check('edit loads the seed headline', (await page.locator('#f-headline').inputValue()).length > 0);

  // 15. Wide-viewport drags (bug 3): the app is a centred 480px column, so
  // a drag that starts outside it (on the page background) must still swipe
  // when it crosses the column — the old #view-builder listener never saw it.
  const wide = await browser.newPage({ viewport: { width: 1280, height: 844 } });
  await wide.goto(`http://127.0.0.1:${PORT}/`, { waitUntil: 'networkidle' });
  await wide.click('#btn-start');
  await wide.click('[data-goto="2"]');
  check('wide page on step 2', await wide.locator('#step-2.active').isVisible());
  await mouseSwipe(wide, 100, 400, 700, 400);
  check('wide drag starting outside the column (right) step 2 -> 1', await wide.locator('#step-1.active').isVisible());
  await mouseSwipe(wide, 1150, 400, 550, 400);
  check('wide drag starting outside the column (left) step 1 -> 2', await wide.locator('#step-2.active').isVisible());
  await wide.click('.step-dot[data-step="3"]');
  check('wide tap on a step dot still works', await wide.locator('#step-3.active').isVisible());
  await wide.close();

  // 16. Export status never lingers across steps/drafts, and the voiceover
  //     placeholder follows the current ad (cosmetic fixes).
  await page.click('.step-dot[data-step="1"]');
  await page.click('[data-format="image-square"]');
  await page.click('[data-template="sale"]');
  await page.click('.step-dot[data-step="3"]');
  const dl4 = page.waitForEvent('download', { timeout: 20000 });
  await page.click('#btn-export-png');
  const d4 = await dl4;
  await d4.saveAs('/tmp/admaker-test-status.png');
  await page.waitForFunction(() => document.querySelector('#export-status').textContent.includes('Saved'), null, { timeout: 5000 });
  check('export status reports saved PNG', (await page.locator('#export-status').textContent()).includes('Saved 1080 × 1080 PNG'));
  await page.click('.step-dot[data-step="2"]');
  await page.click('.step-dot[data-step="3"]');
  check('export status cleared after leaving and returning to step 3',
    (await page.locator('#export-status').textContent()) === '');
  await page.click('#btn-save-ad');
  await page.waitForTimeout(300);
  check('save sets status', (await page.locator('#export-status').textContent()).includes('Saved to My ads'));
  check('save status does not claim cloud backup when unconfigured',
    !(await page.locator('#export-status').textContent()).includes('cloud repo'));
  await page.click('#btn-my-ads');
  await page.click('#btn-start');
  await page.click('[data-goto="2"]');
  await page.click('[data-goto="3"]');
  check('export status cleared on a fresh draft',
    (await page.locator('#export-status').textContent()) === '');
  // Voiceover placeholder: launch template's own copy, not the Sale line.
  // (The voiceover box lives in the audio section, shown for video only.)
  await page.click('.step-dot[data-step="1"]');
  await page.click('[data-format="video-15"]');
  await page.click('[data-template="launch"]');
  await page.click('.step-dot[data-step="3"]');
  await page.waitForTimeout(300);
  await page.fill('#f-voice-script', '');
  const phLaunch = await page.locator('#f-voice-script').getAttribute('placeholder');
  check('voiceover placeholder follows launch ad',
    phLaunch && phLaunch.includes('Something new is here') && !phLaunch.includes('BIG SALE'), phLaunch);
  await page.click('.step-dot[data-step="1"]');
  await page.click('[data-template="sale"]');
  await page.click('.step-dot[data-step="3"]');
  await page.waitForTimeout(300);
  await page.fill('#f-voice-script', '');
  const phSale = await page.locator('#f-voice-script').getAttribute('placeholder');
  check('voiceover placeholder follows sale ad',
    phSale && phSale.includes('BIG SALE') && !phSale.includes('Something new'), phSale);

  // 17. Improvement round (Dec 4).
  // 17a. Platform presets pick the right format.
  await page.click('.step-dot[data-step="1"]');
  check('7 platform presets', (await page.locator('#preset-row .chip').count()) === 7);
  await page.click('[data-preset="tiktok"]');
  check('TikTok preset picks video-15', await page.locator('[data-format="video-15"].selected').isVisible());
  await page.click('[data-preset="linkedin"]');
  check('LinkedIn preset picks landscape', await page.locator('[data-format="image-landscape"].selected').isVisible());
  await page.click('[data-preset="ig-post"]');
  check('Instagram post preset picks square', await page.locator('[data-format="image-square"].selected').isVisible());
  // 17b. Selected state is obvious: checkmark + aria-pressed.
  const selAfter = await page.evaluate(() => {
    const el = document.querySelector('[data-format="image-square"].selected');
    return window.getComputedStyle(el, '::after').content;
  });
  check('selected format card shows a checkmark', selAfter.includes('Selected'), selAfter);
  check('selected format card has aria-pressed', (await page.locator('[data-format="image-square"].selected').getAttribute('aria-pressed')) === 'true');
  check('selected template card has aria-pressed', (await page.locator('[data-template="sale"].selected').getAttribute('aria-pressed')) === 'true');

  // 17c. Preview zoom: 50% shrinks the canvas, Fit restores it.
  await page.click('[data-goto="2"]');
  await page.waitForTimeout(300);
  await page.click('#zoom-row-2 [data-zoom="50"]');
  check('zoom 50% applies the class', await page.evaluate(() => document.querySelector('#preview-wrap-2').classList.contains('zoom-50')));
  const zoom50 = await page.evaluate(() => {
    const w = document.querySelector('#preview-wrap-2').getBoundingClientRect().width;
    const c = document.querySelector('#preview-canvas').getBoundingClientRect().width;
    return Math.round((c / w) * 100);
  });
  check('zoom 50% canvas is about half the column', zoom50 >= 45 && zoom50 <= 55, zoom50 + '%');
  await page.click('#zoom-row-2 [data-zoom="fit"]');
  check('zoom Fit restores the class', await page.evaluate(() => document.querySelector('#preview-wrap-2').classList.contains('zoom-fit')));

  // 17d. Undo / redo restores the headline (and the field follows).
  await page.fill('#f-headline', 'Undo Test');
  await page.waitForTimeout(1200); // debounced history push
  check('draft-saved note shows', (await page.locator('#draft-saved').textContent()).includes('Draft saved'));
  await page.click('#btn-undo');
  await page.waitForTimeout(300);
  check('undo restores the previous headline', (await page.locator('#f-headline').inputValue()) === 'BIG SALE');
  await page.click('#btn-redo');
  await page.waitForTimeout(300);
  check('redo restores the edited headline', (await page.locator('#f-headline').inputValue()) === 'Undo Test');
  // Canvas aria-label describes the ad for screen readers.
  check('preview canvas has a spoken description',
    (await page.locator('#preview-canvas').getAttribute('aria-label') || '').includes('Undo Test'));

  // 17e. Animation controls appear for video, and selections stick.
  await page.click('.step-dot[data-step="1"]');
  await page.click('[data-format="video-15"]');
  await page.click('[data-goto="2"]');
  await page.waitForTimeout(300);
  check('animation controls visible for video', await page.locator('#anim-group').isVisible());
  await page.click('#anim-type-row [data-anim="zoom"]');
  check('zoom animation selected', await page.locator('#anim-type-row [data-anim="zoom"].selected').isVisible());
  await page.click('#anim-speed-row [data-speed="2"]');
  check('2x speed selected', await page.locator('#anim-speed-row [data-speed="2"].selected').isVisible());
  await page.click('#anim-entrance-row [data-entrance="early"]');
  check('early entrance selected', await page.locator('#anim-entrance-row [data-entrance="early"].selected').isVisible());

  // 17f. Audio mix sliders + MP4 honesty (Chromium has no MP4 recording).
  await page.click('[data-goto="3"]');
  await page.waitForTimeout(300);
  await page.evaluate(() => {
    const set = (sel, v) => { const el = document.querySelector(sel); el.value = v; el.dispatchEvent(new Event('input', { bubbles: true })); };
    set('#f-voice-vol', 50);
    set('#f-voice-offset', 2);
  });
  check('voice volume label follows the slider', (await page.locator('#voice-vol-label').textContent()) === '50%');
  check('voice offset label follows the slider', (await page.locator('#voice-offset-label').textContent()) === '2s');
  // MP4 honesty: the button shows exactly where the browser can record it.
  const mp4Here = await page.evaluate(() => { try { return MediaRecorder.isTypeSupported('video/mp4'); } catch (e) { return false; } });
  check('MP4 button matches browser capability',
    mp4Here ? await page.locator('#btn-export-mp4').isVisible() : await page.locator('#btn-export-mp4').isHidden(),
    'isTypeSupported(video/mp4) = ' + mp4Here);
  if (!mp4Here) {
    check('MP4 note explains honestly where it is not available', (await page.locator('#mp4-note').textContent()).includes('Safari'));
  }

  // 17g. Image generation feedback: loading state, then retry + kept copy.
  await page.click('.step-dot[data-step="2"]');
  await page.fill('#f-prompt', 'a cozy coffee shop, latte art, warm morning light');
  await page.click('#btn-gen-image');
  await page.waitForTimeout(400);
  check('generation progress shows while working', await page.locator('#ai-image-progress').isVisible());
  check('generation elapsed ticks', /Working… \d+s/.test(await page.locator('#ai-image-elapsed').textContent()), await page.locator('#ai-image-elapsed').textContent());
  await page.waitForTimeout(2500);
  check('retry button appears after a failed generation', await page.locator('#btn-retry-image').isVisible());
  check('failure message keeps the copy', (await page.locator('#ai-image-status').textContent()).includes('Your words are unchanged'));
  check('image history hidden with no successful generation', await page.locator('#image-history').isHidden());

  // 17h. Custom filename + copy image after a PNG export.
  await page.click('.step-dot[data-step="1"]');
  await page.click('[data-format="image-square"]');
  await page.click('[data-template="sale"]');
  await page.click('[data-goto="2"]');
  await page.click('[data-goto="3"]');
  await page.fill('#f-filename', 'my-launch-ad');
  const dl5 = page.waitForEvent('download', { timeout: 20000 });
  await page.click('#btn-export-png');
  const d5 = await dl5;
  check('custom filename used for the PNG', d5.suggestedFilename().startsWith('my-launch-ad-image-square-'), d5.suggestedFilename());
  await d5.saveAs('/tmp/admaker-test-custom.png');
  check('PNG toast shows the custom filename', (await page.locator('#export-toast').textContent()).includes('my-launch-ad'));
  check('copy-image button appears after a PNG export', await page.locator('#btn-copy-image').isVisible());

  // 17j. Real MP4 export where the browser supports it (this Chromium
  // does): the file must be a genuine MP4 (ftyp box), never a renamed webm.
  await page.click('.step-dot[data-step="1"]');
  await page.click('[data-format="video-15"]');
  await page.click('[data-goto="2"]');
  await page.click('[data-goto="3"]');
  await page.waitForTimeout(300);
  const mp4Here2 = await page.evaluate(() => { try { return MediaRecorder.isTypeSupported('video/mp4'); } catch (e) { return false; } });
  if (mp4Here2) {
    check('MP4 button visible where supported', await page.locator('#btn-export-mp4').isVisible());
    const dl6 = page.waitForEvent('download', { timeout: 60000 });
    await page.click('#btn-export-mp4');
    const d6 = await dl6;
    const mpath = '/tmp/admaker-test-video.mp4';
    await d6.saveAs(mpath);
    const mbuf = fs.readFileSync(mpath);
    check('MP4 downloads as .mp4', d6.suggestedFilename().endsWith('.mp4'), d6.suggestedFilename());
    check('MP4 file is non-empty', mbuf.length > 10000, `${mbuf.length} bytes`);
    check('MP4 file has an ftyp box (real MP4, not renamed webm)',
      mbuf.length > 8 && mbuf.toString('ascii', 4, 8) === 'ftyp', mbuf.subarray(0, 12).toString('hex'));
    check('MP4 toast shows the filename', (await page.locator('#export-toast').textContent()).includes('.mp4'));
  } else {
    check('MP4 button hidden where unsupported', await page.locator('#btn-export-mp4').isHidden());
  }

  // 17i. Desktop two-column layout at 1280px: preview left + sticky, no overflow.
  const desk = await browser.newPage({ viewport: { width: 1280, height: 844 } });
  await desk.goto(`http://127.0.0.1:${PORT}/`, { waitUntil: 'networkidle' });
  await desk.click('#btn-start');
  await desk.click('[data-goto="2"]');
  await desk.waitForTimeout(300);
  const editorGrid = await desk.evaluate(() => {
    const el = document.querySelector('#step-2 .editor');
    const cs = window.getComputedStyle(el);
    return { display: cs.display, cols: cs.gridTemplateColumns.split(' ').length };
  });
  check('desktop editor is a two-column grid', editorGrid.display === 'grid' && editorGrid.cols === 2, JSON.stringify(editorGrid));
  check('desktop preview column is sticky', await desk.evaluate(() => window.getComputedStyle(document.querySelector('#step-2 .preview-col')).position) === 'sticky');
  check('no horizontal overflow at 1280px', await desk.evaluate(() => document.documentElement.scrollWidth === 1280));
  await desk.click('[data-goto="3"]');
  await desk.waitForTimeout(300);
  check('desktop step 3 is a two-column grid', await desk.evaluate(() => window.getComputedStyle(document.querySelector('#step-3.active')).display) === 'grid');
  await desk.click('.step-dot[data-step="1"]');
  await desk.waitForTimeout(300);
  check('desktop format grid is 3 across', await desk.evaluate(() => window.getComputedStyle(document.querySelector('#format-grid')).gridTemplateColumns.split(' ').length) === 3);
  const cssText = await desk.evaluate(() => fetch('/styles.css').then((r) => r.text()));
  check('CSS has visible focus styles', cssText.includes(':focus-visible'));
  check('CSS has the desktop breakpoint', cssText.includes('@media (min-width: 900px)'));
  await desk.close();

  // 18. Fix round (Dec 4) — the 7 acceptance-test failures.
  // Stub the AI routes so copy + voice succeed without a backend.
  await page.route('**/api/generate-copy', async (route) => {
    await route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ options: [
      { headline: 'Fresh Drop Alert', sub: 'New styles just landed.', cta: 'Shop the drop' },
      { headline: 'Weekend Treat', sub: 'Something special for you.', cta: 'Grab yours' },
      { headline: 'Limited Offer', sub: 'While stocks last.', cta: 'Claim now' },
    ] }) });
  });
  const wavBuf = (() => {
    const data = Buffer.alloc(44 + 16000, 0);
    data.write('RIFF', 0); data.writeUInt32LE(36 + 16000, 4); data.write('WAVE', 8);
    data.write('fmt ', 12); data.writeUInt32LE(16, 16); data.writeUInt16LE(1, 20);
    data.writeUInt16LE(1, 22); data.writeUInt32LE(8000, 24); data.writeUInt32LE(16000, 28);
    data.writeUInt16LE(2, 32); data.writeUInt16LE(16, 34); data.write('data', 36);
    data.writeUInt32LE(16000, 40);
    return data;
  })();
  await page.route('**/api/tts', async (route) => {
    await route.fulfill({ status: 200, contentType: 'audio/wav', body: wavBuf });
  });

  // 18a. Draft restore across a reload: headline, prompt, style, format,
  // note, and undo history all survive; Start offers to continue.
  await page.evaluate(() => localStorage.clear());
  await page.goto(`http://127.0.0.1:${PORT}/`, { waitUntil: 'networkidle' });
  await page.click('#btn-start');
  await page.click('[data-preset="ig-story"]');
  await page.click('[data-goto="2"]');
  await page.waitForTimeout(300);
  await page.fill('#f-headline', 'Reload Test Headline');
  await page.waitForTimeout(1200);
  await page.fill('#f-prompt', 'a cozy coffee shop, latte art, warm morning light');
  await page.click('#style-row [data-style="premium"]');
  await page.waitForTimeout(300);
  await page.reload({ waitUntil: 'networkidle' });
  await page.waitForTimeout(400);
  check('Start offers to continue the saved draft', (await page.locator('#btn-start').textContent()).includes('Continue your ad'));
  check('Start fresh appears with a saved draft', await page.locator('#btn-start-fresh').isVisible());
  await page.click('#btn-start');
  await page.click('[data-goto="2"]');
  await page.waitForTimeout(300);
  check('headline survives reload', (await page.locator('#f-headline').inputValue()) === 'Reload Test Headline');
  check('image prompt survives reload', (await page.locator('#f-prompt').inputValue()) === 'a cozy coffee shop, latte art, warm morning light');
  check('Premium style survives reload', await page.locator('#style-row [data-style="premium"].selected').isVisible());
  check('Story format survives reload', (await page.locator('#preview-size-label').textContent()).includes('1920'));
  check('"Draft restored" note shows after reload', (await page.locator('#draft-saved').textContent()).includes('Draft restored'));
  check('Undo is enabled after reload (history survived)', await page.locator('#btn-undo').isEnabled());

  // 18b. Undo/redo is atomic: applying suggested copy pushes one entry
  // holding the WHOLE draft, so undo/redo never split headline and format.
  await page.click('.step-dot[data-step="1"]');
  await page.click('[data-preset="ig-post"]');
  await page.click('[data-preset="ig-story"]');
  await page.click('[data-goto="2"]');
  await page.waitForTimeout(300);
  await page.click('#btn-ai-copy');
  await page.waitForTimeout(500);
  await page.click('#copy-options .copy-option');
  await page.waitForTimeout(300);
  check('suggested copy applied', (await page.locator('#f-headline').inputValue()) === 'Fresh Drop Alert');
  await page.click('#btn-undo');
  await page.waitForTimeout(300);
  check('undo reverts the headline but keeps the Story format',
    (await page.locator('#f-headline').inputValue()) === 'Reload Test Headline'
    && (await page.locator('#preview-size-label').textContent()).includes('1920'));
  await page.click('#btn-redo');
  await page.waitForTimeout(300);
  check('redo restores both the headline and the Story format',
    (await page.locator('#f-headline').inputValue()) === 'Fresh Drop Alert'
    && (await page.locator('#preview-size-label').textContent()).includes('1920'));

  // 18c. Preset carries into step 2, and presets are mutually exclusive.
  await page.click('.step-dot[data-step="1"]');
  await page.click('[data-preset="ig-story"]');
  await page.click('[data-goto="2"]');
  await page.waitForTimeout(300);
  check('preset Story carries into step 2', (await page.locator('#preview-size-label').textContent()).includes('1920'));
  await page.click('.step-dot[data-step="1"]');
  await page.click('[data-preset="tiktok"]');
  await page.click('[data-preset="shorts"]');
  const selPresets = await page.evaluate(() => [...document.querySelectorAll('#preset-row .chip.selected')].map((c) => c.dataset.preset));
  check('only one preset selected at a time', selPresets.length === 1 && selPresets[0] === 'shorts', JSON.stringify(selPresets));

  // 18d. Voice-take row fits inside the Sound card at 390px.
  await page.click('[data-preset="tiktok"]');
  await page.click('[data-goto="2"]');
  await page.click('[data-goto="3"]');
  await page.waitForTimeout(300);
  await page.fill('#f-voice-script', 'Something new is here. Meet the next big thing. Be first to try it.');
  await page.click('#btn-gen-voice');
  await page.waitForTimeout(1500);
  const takeFit = await page.evaluate(() => {
    const row = document.querySelector('.take-row');
    const card = document.querySelector('.audio-section');
    if (!row || !card) return null;
    const del = [...row.querySelectorAll('button')].pop();
    return {
      delRight: Math.round(del.getBoundingClientRect().right),
      cardRight: Math.round(card.getBoundingClientRect().right),
      scroll: card.scrollWidth, client: card.clientWidth,
    };
  });
  check('voice-take Delete button is inside the card', !!takeFit && takeFit.delRight <= takeFit.cardRight - 14, JSON.stringify(takeFit));
  check('Sound card has no horizontal overflow', !!takeFit && takeFit.scroll === takeFit.client, JSON.stringify(takeFit));

  // 18e. Motion speed is labelled honestly (animation-only, length unchanged).
  await page.click('.step-dot[data-step="2"]');
  await page.waitForTimeout(300);
  const motionText = await page.evaluate(() => document.querySelector('#anim-group').parentElement.textContent);
  check('speed is labelled Motion speed', /Motion speed/.test(motionText));
  check('note says it does not change the video length', /doesn.t change the video length/.test(motionText));

  // 18f. Start fresh blanks the draft; Start goes back to "Start a new ad".
  await page.reload({ waitUntil: 'networkidle' });
  await page.waitForTimeout(400);
  await page.click('#btn-start-fresh');
  await page.click('[data-goto="2"]');
  await page.waitForTimeout(300);
  check('Start fresh gives a blank headline', (await page.locator('#f-headline').inputValue()) === 'BIG SALE');
  check('Start fresh gives the Square format', (await page.locator('#preview-size-label').textContent()).includes('1080 × 1080'));
  await page.click('#btn-my-ads'); // topbar home — step 2 has no ← Home button
  await page.waitForTimeout(300);
  check('Start button is back to "Start a new ad" after a fresh start', (await page.locator('#btn-start').textContent()).includes('Start a new ad'));

  // 18h. Undo history survives a reload in full: two headline edits,
  // reload, Undo once must give the FIRST edit (not the seed), Undo
  // again must give the seed. The old code only persisted the history
  // up to the last debounced push, so the first Undo jumped straight
  // to the seed, skipping the first edit.
  await page.evaluate(() => localStorage.clear());
  await page.goto(`http://127.0.0.1:${PORT}/`, { waitUntil: 'networkidle' });
  await page.click('#btn-start');
  await page.click('[data-goto="2"]');
  await page.waitForTimeout(300);
  await page.fill('#f-headline', 'COZY MORNINGS');
  await page.waitForTimeout(1200); // debounced history push
  await page.fill('#f-headline', 'SUMMER DEALS');
  await page.waitForTimeout(1200);
  await page.reload({ waitUntil: 'networkidle' });
  await page.waitForTimeout(400);
  await page.click('#btn-start');
  await page.click('[data-goto="2"]');
  await page.waitForTimeout(300);
  check('headline survives reload', (await page.locator('#f-headline').inputValue()) === 'SUMMER DEALS');
  await page.click('#btn-undo');
  await page.waitForTimeout(300);
  check('undo after reload steps back to the first edit, not the seed', (await page.locator('#f-headline').inputValue()) === 'COZY MORNINGS');
  await page.click('#btn-undo');
  await page.waitForTimeout(300);
  check('second undo after reload reaches the seed', (await page.locator('#f-headline').inputValue()) === 'BIG SALE');

  // 18i. Start fresh re-renders the step-1 highlight immediately: after
  // picking a video preset, Start fresh must show Square selected on
  // step 1 without a reload. The old code left "Video · 15s" lit until
  // a reload re-rendered step 1 (gotoStep only syncs the step 2/3 editors).
  await page.evaluate(() => localStorage.clear());
  await page.goto(`http://127.0.0.1:${PORT}/`, { waitUntil: 'networkidle' });
  await page.click('#btn-start');
  await page.click('[data-format="video-15"]');
  check('Video 15s is selected before Start fresh', await page.locator('[data-format="video-15"].selected').isVisible());
  await page.reload({ waitUntil: 'networkidle' });
  await page.waitForTimeout(400);
  await page.click('#btn-start-fresh');
  await page.waitForTimeout(300);
  check('Start fresh shows Square selected on step 1 without a reload', await page.locator('[data-format="image-square"].selected').isVisible());
  check('Start fresh clears the old Video selection on step 1', await page.locator('[data-format="video-15"].selected').count() === 0);

  // 18j. Edit-ad path re-renders the step-1 highlight: editing the seeded
  // Poster/Event ad from a Square draft must show Poster + Event selected
  // on step 1 without a reload. The old code loaded the saved draft and
  // went to step 2 without re-rendering step 1, so going back showed the
  // previous draft's Square + Sale still lit.
  await page.evaluate(() => localStorage.clear());
  await page.goto(`http://127.0.0.1:${PORT}/`, { waitUntil: 'networkidle' });
  await page.waitForTimeout(400);
  await page.locator('#ads-list .ad-card', { hasText: 'Poster' }).locator('[data-edit]').click();
  await page.waitForTimeout(300);
  check('edit loads the Poster headline on step 2', (await page.locator('#f-headline').inputValue()) === "You're invited");
  check('edit loads the Poster size on step 2', (await page.locator('#preview-size-label').textContent()).includes('1080 × 1350'));
  await page.click('.step-dot[data-step="1"]');
  await page.waitForTimeout(300);
  check('edit shows Poster selected on step 1 without a reload', await page.locator('[data-format="poster"].selected').isVisible());
  check('edit clears the old Square selection on step 1', await page.locator('[data-format="image-square"].selected').count() === 0);
  check('edit shows Event selected on step 1 without a reload', await page.locator('[data-template="event"].selected').isVisible());
  check('edit clears the old Sale selection on step 1', await page.locator('[data-template="sale"].selected').count() === 0);

  // 18g. Sticky preview, measured for real: scroll 900px, the column must
  // sit at the 76px offset on steps 2 and 3 (the old suite only checked
  // the computed position, which passes even when sticky never engages).
  const desk2 = await browser.newPage({ viewport: { width: 1280, height: 844 } });
  await desk2.goto(`http://127.0.0.1:${PORT}/`, { waitUntil: 'networkidle' });
  await desk2.click('#btn-start');
  await desk2.click('[data-format="video-15"]'); // step 3 must be tall enough to scroll
  await desk2.click('[data-goto="2"]');
  await desk2.waitForTimeout(400);
  await desk2.evaluate(() => window.scrollTo(0, 900));
  await desk2.waitForTimeout(400);
  const stick2 = await desk2.evaluate(() => Math.round(document.querySelector('#step-2 .preview-col').getBoundingClientRect().top));
  check('step 2 preview sticks at 76px after scrolling', Math.abs(stick2 - 76) < 30, 'top=' + stick2);
  await desk2.click('[data-goto="3"]');
  await desk2.waitForTimeout(300);
  await desk2.evaluate(() => window.scrollTo(0, 0));
  await desk2.waitForTimeout(200);
  await desk2.evaluate(() => window.scrollTo(0, 900));
  await desk2.waitForTimeout(400);
  const stick3 = await desk2.evaluate(() => Math.round(document.querySelector('#step-3 .preview-col').getBoundingClientRect().top));
  check('step 3 preview sticks at 76px after scrolling', Math.abs(stick3 - 76) < 30, 'top=' + stick3);
  await desk2.close();
} catch (e) {
  console.log('  FAIL e2e threw: ' + (e && e.message));
  failures++;
} finally {
  await browser.close();
  server.close();
}

console.log(`\n${count - failures}/${count} passed`);
process.exit(failures ? 1 : 0);
