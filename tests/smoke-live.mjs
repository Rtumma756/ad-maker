/* AdMaker live smoke — checks the production deployment serves the app
   and that the /api routes answer (503 not_configured until keys are set).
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
for (const route of ['/api/generate-image', '/api/generate-copy', '/api/tts']) {
  const r = await fetch(BASE + route, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{}' });
  const body = await r.text();
  check(`${route} answers 503 not_configured (keys not set yet)`, r.status === 503 && body.includes('not_configured'), `${r.status} ${body.slice(0, 80)}`);
}

console.log(`\n${count - failures}/${count} passed`);
process.exit(failures ? 1 : 0);
