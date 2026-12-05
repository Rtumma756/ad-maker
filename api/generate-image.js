/* POST /api/generate-image — prompt-to-ad visual.
   Engine: OpenRouter black-forest-labs/flux-3-1-image, quality "low"
   ($0.0075/image billed). The previous Gemini gemini-2.5-flash-image path
   never produced a real image — 429 since Dec 4, still 429 after the daily
   reset — and is retired; there is no Gemini fallback.
   Body: { prompt, style, aspect } — aspect "1:1" | "9:16" | "16:9" | "4:5" | "3:4" | "4:3".
   Returns { image: "data:image/png;base64,..." }.
   No key -> 503 not_configured. Upstream 429 -> 429 rate_limited. Other -> 502.
   The generated visual never contains ad text — the canvas overlays the
   headline/sub/CTA, so the model is told to keep the image text-free. */
const { guard, readJson, sendError } = require('./_lib');

const MODEL = 'black-forest-labs/flux-3-1-image';
// FLUX 3 Image takes a resolution tier (1K, 1.5K, 2K, 2.5K, 3.5K, 4K)
// plus aspect_ratio — NOT pixel dimensions ("1024x1024" is rejected 400).
// Quality "low" at 1K bills $0.0075/image.
const RESOLUTION = '1K';
const ASPECTS = new Set(['1:1', '9:16', '16:9', '4:5', '3:4', '4:3']);
// Keep in sync with lib.js IMAGE_STYLES — the client mirrors these lines
// so the user sees the same prompt the server sends. Tuned Dec 4: richer
// style descriptors (lighting, composition, palette, depth, texture, mood).
// Negatives are folded into positive phrasing in the full prompt below.
const STYLE_LINES = {
  photo: 'Photorealistic advertising photograph, shot on a 50mm lens, soft directional daylight, shallow depth of field, true-to-life colour, crisp detail, clean professional composition with one clear subject.',
  illustration: 'Flat modern vector illustration, clean geometric shapes, generous negative space, harmonious limited colour palette, subtle grain texture, polished editorial advertising style.',
  minimal: 'Minimal premium composition, one hero subject, vast calm negative space, soft muted tones with one warm accent, gentle diffused light, quiet confident mood, high-end brand-campaign feel.',
  bold: 'Bold high-energy advertising shot, vivid saturated colour, dramatic directional light with strong shadows, dynamic angle, punchy contrast, crisp edges, made to stop the scroll.',
  premium: 'Luxury editorial photograph, rich warm tones, elegant materials, marble, silk and soft gold accents, soft window light, refined balanced composition, understated premium mood.',
  vibrant: 'Vibrant social-media photograph, saturated candy colours, playful energy, golden-hour glow, lively composition, fresh and fun, made for the feed.',
};

module.exports = async (req, res) => {
  if (req.method !== 'POST') return sendError(res, 405, 'method_not_allowed');
  if (!guard(req, res)) return;
  const apiKey = process.env.OPENROUTER_API_KEY;
  if (!apiKey) return sendError(res, 503, 'not_configured');

  let body;
  try { body = await readJson(req); } catch { return sendError(res, 400, 'bad_request', 'json_required'); }
  const prompt = typeof body.prompt === 'string' ? body.prompt.trim().slice(0, 500) : '';
  const style = STYLE_LINES[body.style] ? body.style : 'photo';
  const aspect = ASPECTS.has(body.aspect) ? body.aspect : '1:1';
  if (!prompt) return sendError(res, 400, 'bad_request', 'prompt_required');

  const fullPrompt = `${STYLE_LINES[style]} Advertisement background visual: ${prompt}. ` +
    'No text, no words, no letters, no logos, no watermark. Leave clear space for overlay text.';

  let upstream;
  try {
    upstream = await fetch('https://openrouter.ai/api/v1/images', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${apiKey}`,
        'Content-Type': 'application/json',
        'HTTP-Referer': 'https://ad-maker-rtumma756.vercel.app',
        'X-Title': 'Make my ad',
      },
      body: JSON.stringify({ model: MODEL, prompt: fullPrompt, n: 1, quality: 'low', resolution: RESOLUTION, aspect_ratio: aspect }),
    });
  } catch {
    return sendError(res, 502, 'upstream_unreachable');
  }
  if (!upstream.ok) {
    if (upstream.status === 429) return sendError(res, 429, 'rate_limited');
    try { console.error(`[generate-image] upstream ${upstream.status}: ${(await upstream.text()).slice(0, 200)}`); } catch {}
    return sendError(res, 502, 'upstream_error');
  }
  let data;
  try { data = await upstream.json(); } catch { return sendError(res, 502, 'upstream_error'); }
  const cost = data?.usage?.cost;
  if (typeof cost === 'number') console.log(`[generate-image] billed cost $${cost}`);
  const item = (data?.data || [])[0] || {};
  if (item.b64_json) {
    return res.status(200).json({ image: `data:image/png;base64,${item.b64_json}` });
  }
  if (item.url) {
    // Fetch the hosted image server-side and return it as base64 so the
    // client contract stays { image: "data:...;base64,..." }.
    try {
      const imgRes = await fetch(item.url);
      if (!imgRes.ok) return sendError(res, 502, 'upstream_error', 'image_fetch_failed');
      const buf = Buffer.from(await imgRes.arrayBuffer());
      const mime = imgRes.headers.get('content-type') || 'image/png';
      return res.status(200).json({ image: `data:${mime};base64,${buf.toString('base64')}` });
    } catch {
      return sendError(res, 502, 'upstream_error', 'image_fetch_failed');
    }
  }
  return sendError(res, 502, 'upstream_error', 'no_image_returned');
};
