# QUALITY-BAR — Make my ad

Standing rules + proven-good list + regression gate. No fix or update ships
unless the suite is green AND the live flow has had a user-perspective
acceptance test (live browser tap-through + phone test). A green suite with an
untested live flow is unfinished work.

## Standing rules (user-set)

1. **Always free (Dec 4, 2026):** free model tiers only, no paid keys, no
   spending, no capped free minutes, no paywall. A paid-only model is skipped,
   never wired.
2. **Always do a UAT as a user (Dec 4, 2026):** every build and fix round gets
   a user-perspective acceptance test — live browser tap-through of the real
   flows plus the phone test — before it is called done.
3. **New fixes must never compromise the basics (Dec 3, 2026):** a regression
   suite runs after each fix or update; no update ships unless it is green.
4. **Seamless switching (Dec 4, 2026):** when a model/engine falters, the
   fallback engages seamlessly — no dropped turns, no dead end. Here: if any
   AI call fails, templates/upload/mic still work.
5. **3-step UI (Dec 1, 2026):** simple 3-step process, each step with its own
   background image and interactive animation, plus a sample image/video
   showing how it works. Mobile-fit 390px, no overflow, swipe navigation,
   less clutter, short crisp screens, few words, visuals over paragraphs,
   clear Next options.
6. **User testing (Nov 29, 2026):** verify every feature pulls the right
   values; apply fixes for anything found.
7. **Voice on iOS (Dec 1, 2026):** recording starts only from a user gesture
   (push-to-talk: one tap = one take); prime the mic with getUserMedia;
   MediaRecorder with play-and-record session and mimeType fallbacks; audio
   blobs in IndexedDB (never localStorage); 2:00 cap with visible timer;
   play back before attaching.

## Models (free tiers only)

- **Gemini gemini-2.5-flash-image** — prompt-to-image visuals, aspect-matched
  to the format. Free tier. No text in generated images (canvas overlays it).
- **Groq openai/gpt-oss-120b** — headline/tagline/CTA suggestions. Free tier.
- **Groq Orpheus canopylabs/orpheus-v1-english, voice `autumn`** — AI
  voiceover, English only, 200-char cap per take. Free tier.
- Video ads = AI image + motion (Ken Burns / text animation on canvas) +
  AI voice and/or music bed → webm via MediaRecorder. True text-to-video
  (Veo etc.) is paid — NOT wired, NOT faked.
- Keys live only in Vercel env vars (`GEMINI_API_KEY`, `GROQ_API_KEY`),
  server-side `/api` routes only. Never in the client bundle, never logged.

## Proven-good list (regression gate)

1. Home renders: 3 steps, animated sample strip, 3 seeded ads, no overflow.
2. Step 1: 6 formats (square 1080×1080, story 1080×1920, wide 1920×1080,
   poster 1080×1350, video 15s 720×1280, video 30s 1280×720), 6 templates.
3. Swipe works with pointer (mouse) AND real touch (CDP) between steps.
4. Editor: headline/sub/CTA/brand, 8 gradients, 5 patterns, 6 text colours,
   4 fonts, 3 layouts; live preview updates as you type.
5. AI image: prompt + 4 styles, aspect-matched, regenerate; failure falls
   back to templates/upload with a plain-words message.
6. AI copy: 3 options, tap to apply; failure falls back silently.
7. AI voice: script prefilled from headline+sub, 200-char cap, take appears
   in the list, plays back, attaches; failure falls back to mic recording.
8. Mic voiceover: push-to-talk, 2:00 cap timer, playback before attach,
   plain-words permission errors.
9. PNG export: exact size per format (square 1080×1080, poster 1080×1350).
10. Video export: real webm (EBML), non-empty, with voiceover + music bed.
11. My ads: save, duplicate, edit, delete; thumbnails render.
12. Reset demo: two-tap inline confirm (never native confirm()); first tap
    arms only, second tap restores the exact 3 seeds.
13. No horizontal overflow at 390px anywhere (home, steps, after reset).
14. No console/page errors during the full flow.
15. `[hidden]` elements stay hidden (class display rules must not beat it).
16. No billing, no sign-in, no paywall anywhere.
17. **Subtext renders everywhere (fix Dec 4):** subtext appears in the live
    preview canvas, the final preview canvas, the exported PNG and the
    exported video frame — verified by white-pixel differentials, not eyeball.
    Root cause was `fitLines` never measuring when the start size was below
    its 18px floor (preview canvases start at 17px/10px).
18. **Voiceover script always follows the current ad (fix Dec 4):** the
    script re-derives from the current headline + sub whenever the ad,
    format, or template changes; a manual edit is kept until the ad changes.
19. **Swipe works with mouse AND touch, at any width (fix Dec 4):** unified
    document-level Pointer Events + `touch-action: pan-y`; drags starting
    outside the centred column (desktop width) still swipe; drags starting
    on inputs/text fields never navigate; a tap right after a swipe is never
    eaten. Root cause was listeners scoped to `#view-builder` (dead outside
    the column) plus a stale-timer bug that nulled a new swipe mid-drag.
20. **Export status never lingers (fix Dec 4):** "Saved … PNG." / "Saved to
    My ads." is cleared on every step navigation and every format/template/
    draft change, so a status line only ever describes the action just taken
    on the current draft — a fresh draft never looks already saved.
21. **Voiceover placeholder follows the current ad (fix Dec 4):** the
    placeholder is derived from the current ad's headline + sub the same way
    the script value is; when the box is empty it shows the current ad's
    copy, never a stale template's line (the hardcoded Sale line used to sit
    under a launch ad).

## Regression gate

- `node tests/regression.mjs` — 85 pure-logic checks (formats, templates,
  prompt/aspect/voice-script helpers, validation, clock, keyframes,
  fitLines/wrapLines, voiceScriptKey, swipeDirection, isDragEndClick,
  per-template voice-script derivation — the placeholder's source).
- `node tests/e2e.spec.mjs` — 75 headless-Chromium checks at 390px (full
  user flows incl. video export with audio, PNG sizes, AI fallbacks, swipe
  mouse + touch, subtext differentials, voice-script carry-over, 1280px
  outside-column drags, export-status clearing, voiceover-placeholder
  derivation).
- `node tests/smoke-live.mjs` — live production checks (homepage + assets
  200, API routes answer 503 `not_configured` until keys are set).

## Phone-only items (never claimed verified)

- Real touch swipe on a phone (headless CDP touch is the proxy).
- iOS Safari mic recording + AI voice playback.
- Video export on a phone (MediaRecorder webm support varies by browser).
- True 390px overflow eyeball (cloud browser cannot resize; headless 390px
  is the proxy).
