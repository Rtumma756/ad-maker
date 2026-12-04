/* Live UI probe — NOT part of the regression suite (it hits production).
   Verifies the deployed app's UI in headless Chromium: presets, styles,
   undo/zoom, animation + audio controls, MP4 capability honesty, desktop
   two-column layout. Needs the CONNECT relay first:
   `node tests/proxy-relay.mjs` in another shell, then `node tests/live-probe.mjs`.
   Exit 0 = green. */
import { chromium } from 'playwright';

const BASE = 'https://ad-maker-rtumma756.vercel.app';
let failures = 0, count = 0;
function check(name, ok, extra = '') {
  count++;
  console.log((ok ? '  PASS ' : '  FAIL ') + name + (extra ? ' — ' + extra : ''));
  if (!ok) failures++;
}

// Needs the CONNECT relay for egress: run `node tests/proxy-relay.mjs`
// in another shell first, then this script.
const browser = await chromium.launch({ channel: 'chromium', args: ['--proxy-server=http://127.0.0.1:3129'] });
const page = await browser.newPage({ viewport: { width: 390, height: 844 } });
page.on('pageerror', (e) => { console.log('  PAGEERROR ' + e.message); failures++; });
try {
  await page.goto(BASE + '/', { waitUntil: 'networkidle' });
  await page.waitForTimeout(800);
  check('home renders live', await page.locator('text=Make an ad in 3 steps').first().isVisible());
  check('no overflow live at 390px', await page.evaluate(() => document.documentElement.scrollWidth === 390));
  await page.click('#btn-start');
  check('7 presets live', (await page.locator('#preset-row .chip').count()) === 7);
  await page.click('[data-preset="ig-post"]');
  check('preset picks square live', await page.locator('[data-format="image-square"].selected').isVisible());
  await page.click('[data-goto="2"]');
  await page.waitForTimeout(400);
  // Style chips render when step 2 syncs the editor (syncEditor), not at boot.
  check('6 style chips live', (await page.locator('#style-row .chip').count()) === 6);
  check('premium style chip live', (await page.locator('#style-row [data-style="premium"]').textContent()) === 'Premium');
  check('vibrant style chip live', (await page.locator('#style-row [data-style="vibrant"]').textContent()) === 'Vibrant');
  check('undo/redo buttons live', await page.locator('#btn-undo').isVisible() && await page.locator('#btn-redo').isVisible());
  check('zoom chips live', (await page.locator('#zoom-row-2 .chip').count()) === 4);
  check('draft-saved note live', (await page.locator('#draft-saved').textContent()).length > 0);
  check('canvas aria-label describes the ad live',
    (await page.locator('#preview-canvas').getAttribute('aria-label') || '').includes('BIG SALE'));
  await page.click('[data-goto="3"]');
  await page.waitForTimeout(400);
  check('filename field live', await page.locator('#f-filename').isVisible());
  // Switch to a video format to check the video-only controls.
  // Navigation is sequential: step 1 -> step 2 -> step 3.
  await page.click('.step-dot[data-step="1"]');
  await page.click('[data-format="video-15"]');
  await page.click('[data-goto="2"]');
  await page.waitForTimeout(400);
  // Animation controls live on step 2 (the editor); audio mix on step 3.
  check('animation group live for video', await page.locator('#anim-group').isVisible());
  const motionNote = await page.evaluate(() => document.querySelector('#anim-group').parentElement.textContent);
  check('motion speed labelled honestly live', /Motion speed/.test(motionNote) && /doesn.t change the video length/.test(motionNote));
  await page.click('[data-goto="3"]');
  await page.waitForTimeout(400);
  check('audio mix sliders live', await page.locator('#f-voice-vol').isVisible() && await page.locator('#f-music-vol').isVisible());
  check('voice offset + trim sliders live', await page.locator('#f-voice-offset').isVisible() && await page.locator('#f-voice-trim').isVisible());
  check('separate audio previews live', await page.locator('#btn-preview-voice').isVisible() && await page.locator('#btn-preview-music').isVisible());
  const mp4 = await page.evaluate(() => { try { return MediaRecorder.isTypeSupported('video/mp4'); } catch (e) { return false; } });
  check('MP4 button matches capability live',
    mp4 ? await page.locator('#btn-export-mp4').isVisible() : await page.locator('#btn-export-mp4').isHidden(), 'mp4=' + mp4);
  check('export progress hidden before export live', await page.locator('#export-progress').isHidden());
  // Undo still works live: change the headline, undo, it comes back.
  await page.click('.step-dot[data-step="2"]');
  await page.fill('#f-headline', 'Live Probe');
  await page.waitForTimeout(1200);
  await page.click('#btn-undo');
  await page.waitForTimeout(300);
  check('undo works live', (await page.locator('#f-headline').inputValue()) === 'BIG SALE');
  // Draft restore live: edit, reload, Start offers to continue, and the
  // headline + style + format + note all come back.
  await page.fill('#f-headline', 'Live Restore');
  await page.waitForTimeout(1200);
  await page.click('#style-row [data-style="premium"]');
  await page.click('.step-dot[data-step="1"]');
  await page.click('[data-preset="ig-story"]');
  await page.reload({ waitUntil: 'networkidle' });
  await page.waitForTimeout(500);
  check('Start offers to continue live', (await page.locator('#btn-start').textContent()).includes('Continue your ad'));
  await page.click('#btn-start');
  await page.click('[data-goto="2"]');
  await page.waitForTimeout(400);
  check('headline survives reload live', (await page.locator('#f-headline').inputValue()) === 'Live Restore');
  check('Premium style survives reload live', await page.locator('#style-row [data-style="premium"].selected').isVisible());
  check('Story format survives reload live', (await page.locator('#preview-size-label').textContent()).includes('1920'));
  check('"Draft restored" note live', (await page.locator('#draft-saved').textContent()).includes('Draft restored'));
  // Desktop layout (1280px): two-column editor, sticky preview.
  const desk = await browser.newPage({ viewport: { width: 1280, height: 900 } });
  await desk.goto(BASE + '/', { waitUntil: 'networkidle' });
  await desk.waitForTimeout(800);
  await desk.click('#btn-start');
  await desk.click('[data-goto="2"]');
  await desk.waitForTimeout(500);
  const grid = await desk.evaluate(() => {
    const el = document.querySelector('#step-2 .editor');
    if (!el) return 'missing';
    return getComputedStyle(el).gridTemplateColumns;
  });
  check('desktop two-column editor live', typeof grid === 'string' && grid.split(' ').length >= 2 && !grid.startsWith('none'), String(grid));
  check('desktop no overflow live', await desk.evaluate(() => document.documentElement.scrollWidth <= 1280));
  // Sticky measured for real: scroll 900px, the column must sit at 76px.
  // (The old check only read the computed position, which passes even when
  // sticky never engages — that is how the Dec 4 failure shipped green.)
  await desk.evaluate(() => window.scrollTo(0, 900));
  await desk.waitForTimeout(400);
  const stickLive = await desk.evaluate(() => Math.round(document.querySelector('#step-2 .preview-col').getBoundingClientRect().top));
  check('desktop sticky preview live (step 2, real scroll)', Math.abs(stickLive - 76) < 30, 'top=' + stickLive);
  await desk.click('.step-dot[data-step="1"]');
  await desk.click('[data-format="video-15"]');
  await desk.click('[data-goto="2"]');
  await desk.waitForTimeout(400);
  await desk.click('[data-goto="3"]');
  await desk.waitForTimeout(400);
  await desk.evaluate(() => window.scrollTo(0, 0));
  await desk.waitForTimeout(200);
  await desk.evaluate(() => window.scrollTo(0, 900));
  await desk.waitForTimeout(400);
  const stickLive3 = await desk.evaluate(() => Math.round(document.querySelector('#step-3 .preview-col').getBoundingClientRect().top));
  check('desktop sticky preview live (step 3, real scroll)', Math.abs(stickLive3 - 76) < 30, 'top=' + stickLive3);
  await desk.close();
} catch (e) {
  console.log('  FAIL probe threw: ' + (e && e.message));
  failures++;
} finally {
  await browser.close();
}
console.log(`\n${count - failures}/${count} passed`);
process.exit(failures ? 1 : 0);
