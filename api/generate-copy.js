/* POST /api/generate-copy — AI ad copy suggestions.
   Free tier only: Groq openai/gpt-oss-120b (chat completions).
   Body: { business, format, template }.
   Returns { options: [{ headline, sub, cta }] x3 }.
   No key -> 503 not_configured. Upstream 429 -> 429 rate_limited. Other -> 502. */
const { guard, readJson, sendError } = require('./_lib');

const MODEL = 'openai/gpt-oss-120b';

module.exports = async (req, res) => {
  if (req.method !== 'POST') return sendError(res, 405, 'method_not_allowed');
  if (!guard(req, res)) return;
  const apiKey = process.env.GROQ_API_KEY;
  if (!apiKey) return sendError(res, 503, 'not_configured');

  let body;
  try { body = await readJson(req); } catch { return sendError(res, 400, 'bad_request', 'json_required'); }
  const business = typeof body.business === 'string' ? body.business.trim().slice(0, 80) : 'a local business';
  const format = typeof body.format === 'string' ? body.format.slice(0, 40) : 'image ad';
  const template = typeof body.template === 'string' ? body.template.slice(0, 40) : 'general';

  let upstream;
  try {
    upstream = await fetch('https://api.groq.com/openai/v1/chat/completions', {
      method: 'POST',
      headers: { Authorization: `Bearer ${apiKey}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        model: MODEL,
        temperature: 0.9,
        response_format: { type: 'json_object' },
        messages: [
          { role: 'system', content: 'You write short punchy ad copy. Reply with JSON only, no other text. Headline max 40 characters, subtext max 100 characters, call-to-action max 20 characters. Plain words, no hype, no emojis.' },
          { role: 'user', content: `Business: ${business}. Format: ${format}. Angle: ${template}. Give 3 different copy options as {"options":[{"headline":"...","sub":"...","cta":"..."}]}.` },
        ],
      }),
    });
  } catch {
    return sendError(res, 502, 'upstream_unreachable');
  }
  if (!upstream.ok) {
    if (upstream.status === 429) return sendError(res, 429, 'rate_limited');
    try { console.error(`[generate-copy] upstream ${upstream.status}: ${(await upstream.text()).slice(0, 200)}`); } catch {}
    return sendError(res, 502, 'upstream_error');
  }
  let data;
  try { data = await upstream.json(); } catch { return sendError(res, 502, 'upstream_error'); }
  let parsed;
  try { parsed = JSON.parse(data?.choices?.[0]?.message?.content || '{}'); } catch { parsed = null; }
  const options = Array.isArray(parsed?.options) ? parsed.options.filter((o) => o && o.headline && o.cta).slice(0, 3) : [];
  if (!options.length) return sendError(res, 502, 'upstream_error', 'no_options_returned');
  res.status(200).json({ options });
};
