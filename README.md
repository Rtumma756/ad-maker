# Make my ad

Prompt-to-ad in the browser: type what you imagine, the models bring it to
life. Image ads, posters, and video ads with audio. Free, no sign-in, no
backend of your own — just serverless `/api` routes calling free-tier models.

**Live:** https://ad-maker-rtumma756.vercel.app (pending first deploy — see below)
**Repo:** https://github.com/Rtumma756/ad-maker

## What it does (v1)

3 steps, per the standing build rule:

1. **Pick format** — Image square 1:1, Story 9:16, Wide 16:9, Poster 4:5,
   Video 15s 9:16, Video 30s 16:9. Template gallery: Sale, New launch,
   Event, Service, Hiring, Offer.
2. **Design it** — ✨ Describe the visual and the AI image model draws it
   (photo / illustration / minimal / bold, aspect-matched, regenerate);
   ✨ AI copy suggestions (headline / subtext / CTA); or use templates and
   your own uploaded photo. Fields + colour/font/layout pickers, live preview.
3. **Preview & export** — Image/poster → PNG at the format's exact size.
   Video → animated preview (Ken Burns + text animation) with 🔊 AI
   voiceover (natural voice) and/or 🎙️ your own mic recording and/or a
   built-in music bed → export webm via MediaRecorder.
   My ads: save, duplicate, edit, delete, Reset demo (two-tap).

## Models (free tiers only — always free)

| Use | Model | Free tier |
|---|---|---|
| Image | Gemini `gemini-2.5-flash-image` | Gemini free tier |
| Copy | Groq `openai/gpt-oss-120b` | Groq free tier |
| Voice | Groq Orpheus `canopylabs/orpheus-v1-english`, voice `autumn` | Groq free tier |

Video = AI image + motion + AI voice. True text-to-video (Veo etc.) is paid
— not wired, not faked.

Keys: `GEMINI_API_KEY` and `GROQ_API_KEY` as Vercel env vars (production
target) on this project. They are read server-side only by `/api/*` and
never reach the browser. If a key is missing, that AI feature reports
plainly ("AI image isn't set up yet") and templates/upload/mic keep working
— seamless fallback, no dead end.

## Run the checks

```bash
node tests/regression.mjs   # 58 checks, pure logic
node tests/e2e.spec.mjs     # 49 checks, headless Chromium at 390px
node tests/smoke-live.mjs   # live production checks
```

Playwright is reused from the CRM checkout (`node_modules` symlink);
`NODE_PATH=~/workspace/crm/node_modules` also works.

## Deploy

Static + serverless deployment to Vercel (team Rtumma756) via the
`create_deployment` API. No Git link — push to GitHub for source, deploy
via API.

```bash
node scripts/deploy-vercel.mjs   # first run creates the project (framework: null)
```

## Files

- `index.html` / `styles.css` / `app.js` — the app
- `lib.js` — pure logic (formats, templates, prompt/aspect/voice helpers)
- `api/` — serverless routes: `generate-image.js`, `generate-copy.js`,
  `tts.js`, `_lib.js` (shared guard/rate-limit; `_`-prefixed, not a route)
- `tests/` — regression, e2e, live smoke
- `QUALITY-BAR.md` — standing rules + proven-good list + regression gate
