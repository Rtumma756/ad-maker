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

  // 4b. AI graceful fallback (no /api backend on the local server):
  // empty prompt asks for words; a real prompt fails cleanly and the editor keeps working.
  check('4 AI style chips', (await page.locator('#style-row .chip').count()) === 4);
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
  check('video controls visible', await page.locator('#video-controls').isVisible());
  check('audio section visible', await page.locator('#audio-section').isVisible());
  check('export video button visible', await page.locator('#btn-export-video').isVisible());
  check('export PNG hidden for video', await page.locator('#btn-export-png').isHidden());
  check('voice script prefilled from headline', (await page.locator('#f-voice-script').inputValue()).includes('Test Launch'));
  await page.click('#btn-gen-voice');
  await page.waitForTimeout(1500);
  check('AI voice fallback message (no backend)', (await page.locator('#ai-voice-status').textContent()).includes('Couldn’t make that voice'));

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
  const dl = await dlPromise;
  const vpath = '/tmp/admaker-test-video.webm';
  await dl.saveAs(vpath);
  const vstat = fs.statSync(vpath);
  check('video downloads as .webm', dl.suggestedFilename().endsWith('.webm'), dl.suggestedFilename());
  check('video file non-empty', vstat.size > 10000, `${vstat.size} bytes`);
  const vhead = fs.readFileSync(vpath).subarray(0, 4).toString('hex');
  check('video file is webm (EBML)', vhead === '1a45dfa3', vhead);
  check('export status reports saved', (await page.locator('#export-status').textContent()).includes('Saved video'));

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
} catch (e) {
  console.log('  FAIL e2e threw: ' + (e && e.message));
  failures++;
} finally {
  await browser.close();
  server.close();
}

console.log(`\n${count - failures}/${count} passed`);
process.exit(failures ? 1 : 0);
