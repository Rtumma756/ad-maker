/* AdMaker live smoke — checks the production deployment serves the app
   and that the /api routes answer. Keys are set in production, so the
   checks below must NOT burn a real model call: they use validation
   errors (empty body / bad JSON) and wrong-method responses only.
   Run: node tests/smoke-live.mjs  (exit 0 = green) */
const BASE = process.env.LIVE_URL || 'https://ad-maker-rtumma756.vercel.app';

let failures = 0, count = 0;
function check(name, ok, extra = '') {
  count++;
  console.log((ok ? '  PASS ' : '  FAIL ') + name + (extra ? ' — ' + extra : ''));
  if (!ok) failures++;
}

async function get(path) {
  const r = await fetch(BASE + path);
  return { status: r.status, text: await r.text() };
}

const home = await get('/');
check('homepage 200', home.status === 200, String(home.status));
check('homepage has app title', home.text.includes('Make my ad'));
check('homepage references lib.js + app.js', home.text.includes('lib.js') && home.text.includes('app.js'));
for (const f of ['/lib.js', '/app.js', '/styles.css']) {
  const r = await get(f);
  check(`${f} 200`, r.status === 200, String(r.status));
}
// Wrong method: 405 without touching any model or key.
for (const route of ['/api/generate-image', '/api/generate-copy', '/api/tts']) {
  const r = await fetch(BASE + route);
  const body = await r.text();
  check(`${route} GET answers 405 method_not_allowed`, r.status === 405 && body.includes('method_not_allowed'), `${r.status} ${body.slice(0, 80)}`);
}
// Empty-body validation errors: these fire before any upstream call.
const img = await fetch(BASE + '/api/generate-image', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{}' });
check('generate-image empty body answers 400 prompt_required', img.status === 400 && (await img.text()).includes('prompt_required'), String(img.status));
const tts = await fetch(BASE + '/api/tts', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{}' });
check('tts empty body answers 400 text_required', tts.status === 400 && (await tts.text()).includes('text_required'), String(tts.status));
const bad = await fetch(BASE + '/api/generate-copy', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{bad json' });
check('generate-copy bad JSON answers 400 json_required', bad.status === 400 && (await bad.text()).includes('json_required'), String(bad.status));

console.log(`\n${count - failures}/${count} passed`);
process.exit(failures ? 1 : 0);
