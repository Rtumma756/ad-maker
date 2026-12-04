/* POST /api/tts — AI voiceover for video ads.
   Free tier only: Groq Orpheus (canopylabs/orpheus-v1-english), voice "autumn"
   (Groq's documented default). Same pattern as bhashacall /api/groq-tts.
   Body: { text, lang } — lang must be "en" (Orpheus is English-only).
   Groq caps input at 200 characters; the client enforces the same cap.
   Returns spoken audio as audio/wav bytes.
   No key -> 503 not_configured. Upstream 429 -> 429 rate_limited. Other -> 502. */
const { guard, readJson, sendError } = require('./_lib');

const MODEL = 'canopylabs/orpheus-v1-english';
const VOICE = 'autumn';

module.exports = async (req, res) => {
  if (req.method !== 'POST') return sendError(res, 405, 'method_not_allowed');
  if (!guard(req, res)) return;
  const apiKey = process.env.GROQ_API_KEY;
  if (!apiKey) return sendError(res, 503, 'not_configured');

  let body;
  try { body = await readJson(req); } catch { return sendError(res, 400, 'bad_request', 'json_required'); }
  const text = typeof body.text === 'string' ? body.text.trim() : '';
  if (!text || text.length > 200) return sendError(res, 400, 'bad_request', 'text_required');
  if (body.lang !== 'en') return sendError(res, 400, 'unsupported_language', 'orpheus_english_only');

  let upstream;
  try {
    upstream = await fetch('https://api.groq.com/openai/v1/audio/speech', {
      method: 'POST',
      headers: { Authorization: `Bearer ${apiKey}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ model: MODEL, input: text, voice: VOICE, response_format: 'wav' }),
    });
  } catch {
    return sendError(res, 502, 'upstream_unreachable');
  }
  if (!upstream.ok) {
    if (upstream.status === 429) return sendError(res, 429, 'rate_limited');
    try { console.error(`[tts] upstream ${upstream.status}: ${(await upstream.text()).slice(0, 200)}`); } catch {}
    return sendError(res, 502, 'upstream_error');
  }
  const wav = await upstream.arrayBuffer();
  res.status(200).setHeader('Content-Type', 'audio/wav').setHeader('Cache-Control', 'no-store');
  res.send(Buffer.from(wav));
};
