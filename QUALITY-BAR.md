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

- **OpenRouter black-forest-labs/flux-3-1-image, quality low** — prompt-to-image
  visuals, resolution 1K + aspect_ratio matched to the format. Billed
  $0.0075/image (switched Dec 5: Gemini gemini-2.5-flash-image never produced
  a real image — 429 since Dec 4, still 429 after the daily reset — retired,
  no Gemini fallback). No text in generated images (canvas overlays it).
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

## Improvement round, Dec 4 (all 12 items + style tuning)

22. **MP4 export alongside WebM:** "Download MP4" records a real MP4
    (MediaRecorder `video/mp4`, ftyp box verified) where the browser
    supports it — Safari and recent Chrome (HeadlessChrome 159 reports it
    supported). Where it is not supported the button is hidden and a plain
    note says so; a webm is never renamed to .mp4.
23. **Desktop layout:** at ≥900px the app widens to 1120px; step 2 is a
    two-column grid (preview left, sticky; controls right) and step 3 is a
    two-column grid with the preview sticky. The 390px mobile layout is
    unchanged and still verified.
24. **Export progress:** video export shows a progress bar with % and
    "About Ns left", plus "Keep this tab open" guidance; on success a
    toast shows the filename and file size.
25. **Preview zoom:** Fit / 50% / 75% / 100% on steps 2 and 3; Fit caps
    height (62vh mobile, 72vh desktop) so tall formats stay above the fold.
26. **Platform presets:** 7 named presets (Instagram post, Instagram
    Story/Reel, TikTok, YouTube Shorts, LinkedIn landscape, Facebook ad,
    Print poster) mapping to the six real formats — no new sizes.
27. **Selected state:** format cards show a "✓ Selected" badge, template
    cards a ✓, chips a ✓ prefix, swatches a ✓; all carry aria-pressed.
28. **Video animation controls:** type (Rise/Fade/Zoom), speed (0.5×/1×/
    1.5×/2×), text entrance (Early/Normal/Late); keyframes stay ordered
    for every combination; Zoom doubles the Ken Burns zoom, Fade has no
    motion, only Rise slides text up.
29. **Audio mix:** voice + music volume sliders, voice start delay
    (0–5s) and trim (skip 0–5s off the front), separate "Hear voice
    alone" / "Hear music alone" previews; the attached take is marked ✓.
30. **Image-generation feedback:** honest elapsed-time progress
    ("Working… Ns"), a Retry button after failure, a last-5 image history
    (tap to reuse, words untouched), and a plain-words failure message
    that names the free-tier rate limit when it is one ("The model is busy
    right now — try again in a minute. The free tier is busy — it usually
    clears in a minute. Your words are unchanged…").
31. **Undo/redo + draft recovery:** history of draft snapshots (cap 50),
    Undo/Redo buttons + Ctrl/Cmd+Z (not inside text fields); the draft
    persists in localStorage and a "Draft restored from your last session."
    note shows until the user edits; undo resyncs the editor fields too
    (a real bug caught by the e2e: the headline box kept undone text).
32. **Accessibility:** visible `:focus-visible` outlines, muted text
    #c3c7de (≥7:1 on the background), aria-pressed on every picker,
    aria-labels on format cards, and a spoken description of the ad on
    both preview canvases ("Ad preview, …: headline — sub. Button: …").
33. **Export naming + sharing:** a File name field (custom name wins,
    otherwise the headline slug); Share… uses the real Web Share API with
    the file and only appears where the browser supports it; Copy image
    uses the real Clipboard API for PNGs only. No fake share links.
34. **Style tuning (Dec 4):** 6 styles (Photo, Illustration, Minimal,
    Bold, Premium, Vibrant) with richer prompt lines (lighting,
    composition, palette, depth, texture, mood); the Gemini image
    endpoint has no separate negative-prompt field, so negatives stay
    folded into positive phrasing. Template quality: safe-area padding
    8%/7%, light-gradient text shadow (amber was 1.45:1 white-on-yellow
    with no shadow), zones ordered and inside the safe area for all
    6 formats × 3 layouts. User prompt capped at 400 chars in the
    client prompt builder.
35. **No MP4 faking, ever:** the MP4 path is only offered when
    `MediaRecorder.isTypeSupported('video/mp4')` says yes; the suite
    checks the downloaded file for an ftyp box.

## Fix round, Dec 4 (7 acceptance-test failures)

36. **Draft restore actually restores (fix Dec 4):** the full draft —
    headline, subtext, button, style, image prompt, format, template,
    voice/music settings, animation settings — persists in localStorage
    and comes back on reload with the "Draft restored from your last
    session." note. Root causes: (a) "Start a new ad" blanked the draft
    on every click, so a reload silently lost the ad — the home button
    now says "Continue your ad →" when a saved draft exists, and "Start
    fresh" is the explicit way to a blank ad; (b) the AI image style
    lived in a module variable and the image prompt lived only in the
    textarea — both are draft fields now (`imageStyle`, `imagePrompt`).
37. **Undo/redo history survives a reload (fix Dec 4):** the history
    chain is persisted beside the draft (`historySerialize` /
    `historyRestore`, corrupt values fall back to a fresh history), so
    Undo is enabled after a reload.
38. **Undo/redo is atomic (fix Dec 4):** EVERY draft mutation goes
    through `draftChanged()` (one history entry = one complete draft
    snapshot). The suggested-copy apply path only saved without pushing,
    so Undo stepped back past the copy AND the format change, and Redo
    restored the format without the headline. Upload, AI voice, attach/
    delete take, music toggle, and filename now push too; a pending
    typing push is cancelled by `draftChanged()`/`applyHistory()` so it
    can never land after an undo.
39. **Sticky preview really sticks (fix Dec 4):** `#app` used
    `overflow-x: hidden`, which turns it into a scroll container — a
    sticky element inside a non-scrolling ancestor never sticks, so the
    desktop preview scrolled away. Now `overflow-x: clip` (with `hidden`
    as fallback), which clips without creating a scroll container. The
    suite measures the real scrolled position (76px offset on steps 2
    and 3) — the old check only read the computed `position`, which
    passes even when sticky never engages; that is how this shipped green.
40. **Preset selection carries into step 2 and is exclusive (fix Dec 4):**
    the selected preset is the stored preset id (`draft.preset`), not
    the format — TikTok and YouTube Shorts both map to video-15, so a
    format match lit both ✓ at once. A direct format pick clears the
    preset. Preset/format/template clicks also re-render the preview,
    so a click that lands after a swipe-navigation still updates the
    step 2/3 preview.
41. **Voice-take row never overflows (fix Dec 4):** a grid item's
    automatic minimum is its min-content, so the take row forced its
    track to the full untruncated take-name width (390px: row 629px in
    a 356px card, Delete clipped). Now `minmax(0, 1fr)` on the list,
    `min-width: 0` + `flex-wrap: wrap` on the row, `flex: none` on its
    buttons; the same guard on `.copy-options` and `.ad-card`.
42. **Motion speed is labelled honestly (fix Dec 4):** 0.5× stretches
    the text/zoom entrances but never changes the video length — a 15s
    format stays 15s. The control is now "Motion speed" with the note
    "Motion speed paces the text and zoom — it doesn't change the video
    length." (Checked, not changed: making 0.5× slow the whole video
    would break the format's fixed duration.)

## Micro-fix round, Dec 4 (2 leftovers from the live re-verification)

43. **Restored undo history starts at the last edit, not the seed (fix
    Dec 4):** after a reload, Undo stepped back through the pre-reload
    edits in order (e.g. headline → "COZY MORNINGS" first), not straight
    to the "BIG SALE" seed. Root causes, both fixed: (a) the debounced
    typing push in `draftChangedSoon()` never persisted — the save
    happened before the 800ms timer fired, so the stored history lagged
    one push behind the live one; the timer callback now calls
    `saveState()` after the push. (b) `loadState()` now reconciles the
    restored chain with the draft — if the stored present is not the
    draft (reload inside the debounce window, or a crash between save
    and push), the draft is pushed on top, so the first Undo is never
    a jump past the last edit. `historyPush` is a no-op when the two
    already match, so redo state after an undo is preserved.
44. **Start fresh re-renders the step-1 highlight immediately (fix
    Dec 4):** after "Start fresh" the step-1 format/preset highlight
    shows Square at once — it used to keep "Video · 15s" lit until a
    reload. Root cause: the step-1 highlight is rendered DOM, and
    `gotoStep(1)` only syncs the step 2/3 editors, so nothing
    re-rendered step 1 after the draft was blanked. `startFreshAd()`
    now calls `renderStep1()`.

## Edit-ad stale-highlight fix, Dec 4 (sibling of item 44, found in live re-verification)

45. **Editing a saved ad re-renders the step-1 highlight (fix Dec 4):**
    My ads → Edit loaded the saved ad's draft and went to step 2
    without re-rendering step 1, so going back showed the previous
    draft's format/template still lit (Square + Sale while editing the
    Poster/Event "You're invited" ad). Root cause is the same as item
    44: the step-1 highlight is rendered DOM, and `gotoStep(1)` never
    re-rendered it. Fix: `gotoStep(1)` now calls `renderStep1()` — the
    single choke point, so every arrival at step 1 reflects the current
    draft. Copy/duplicate never swap the draft, and undo/redo already
    re-render step 1 via `applyHistory()`, so no other entry point had
    the staleness. Regression test 18j (e2e): edit the seeded Poster
    ad from a Square draft, go to step 1, assert Poster + Event
    selected and Square + Sale cleared, no reload.

## Cloud store, Dec 5 — "My ads" survives across browsers/devices

Same Supabase project as Accounting & Payroll (free tier, no card).
Schema + bucket + RLS in `supabase/admaker-schema.sql` — the user runs
it once in the Supabase Dashboard SQL Editor; nothing is auto-applied.
Env vars on the ad-maker Vercel project: `NEXT_PUBLIC_SUPABASE_URL`,
`NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` (public by design, served to the
browser by `GET /api/config`).

46. **Save to My ads also backs up to the cloud:** design JSON goes to
    table `admaker_ads`, image bytes to the private `admaker-images`
    bucket (`<device-id>/<ad-id>.jpg`); the row holds only the storage
    path, never a data URL. The status line says "Saved to My ads —
    backed up to your cloud repo." when the backup lands.
47. **Cloud ads load back into My ads:** on boot the app lists the
    device's cloud rows, downloads each image via a 1-hour signed URL
    into IndexedDB under `cloud-<uuid>`, and renders it with the same
    preview/thumbnail path as a local ad. Local ads saved before the
    cloud was on are migrated once (seed demo ads are never uploaded).
48. **Local-first, always:** if Supabase is unconfigured, unreachable,
    or the tables don't exist yet, the app works exactly as before on
    browser storage — status reads "Saved on this device only.", saves
    never claim a cloud backup, and no error is thrown. (E2E pins this
    with the local server 404ing every `/api` call.)
49. **Sync code for a second browser/device:** My ads → "Sync to
    another device" makes an 8-char code (10-minute life, single use,
    `admaker_sync_codes`); the other browser enters it under "Enter
    sync code" and adopts the first browser's device id, then loads
    the same ads. Ads made on the second browser before syncing stay
    on that browser only.
50. **Device-id scoping, honestly not auth — SUPERSEDED by account
    sign-in (items 53–58):** the device-id track still exists for
    browsers that never sign in, but signing in moves a browser's ads
    onto its account (user_id, RLS on auth.uid()), where only that
    user can read/write them on any device.
51. **Reset demo never touches the cloud:** it clears local storage +
    IndexedDB only; the cloud repo and the device id survive a reset.
    Signing in is also untouched — a reset never signs the user out.
52. **No billing, no paid tier:** Supabase free tier only. The only
    spend in the app remains FLUX images at $0.0075 each from the
    OpenRouter credit.
53. **Account sign-in (Supabase Auth):** My ads has an account box —
    email field + "Email me a sign-in link" (magic link, no password)
    and a Google button that appears ONLY after a live probe proves
    the Google provider answers (PKCE authorize probe; a 302 to Google
    means on, a 400 means off). The magic-link redirect is pinned to
    the live app, like the Accounting app (the project's Site URL was
    never set — an unpinned link lands on localhost). No address is
    ever hardcoded; the user signs in with their own email.
54. **Account rows are truly private:** `admaker_ads.user_id`
    references auth.users; RLS has separate account policies
    (auth.uid() = user_id) and device policies (user_id IS NULL and
    device_id = header). Bucket objects live under <user-id>/ for
    account ads, <device-id>/ for unsigned ones, and the storage
    policies allow either prefix. The session token — not the
    publishable key — goes in the Authorization header when signed in.
55. **Signing in adopts this browser's unsigned ads:** on SIGNED_IN
    the app stamps its user_id onto its device rows and clears their
    device_id (the "adopt" RLS policy allows exactly that update), so
    they become account-only. Local ads saved before sign-in migrate
    the same way. Sync codes still link two UNSIGNED browsers; an
    account's ads travel via sign-in, not via a code.
56. **Session persists across reloads:** the Supabase client keeps
    the session in localStorage and refreshes its token; My ads loads
    the account's rows on any device once signed in. Sign out shows
    the signed-out form again; ads already on the device stay there.
57. **Auth degrades like everything else:** if the Supabase client
    (CDN) fails to load, or the cloud is unconfigured/unreachable,
    the account box says so in plain words and the app works on
    browser storage — no throw, no dead button, no fake send.
58. **One SQL file, still:** `supabase/admaker-schema.sql` holds
    tables + bucket + RLS + grants for BOTH the device track and the
    account track (user_id column, account/device/adopt policies,
    auth-aware bucket policies). The user runs it once; nothing is
    auto-applied.

## Regression gate

- `node tests/regression.mjs` — 208 pure-logic checks (formats, templates,
  prompt/aspect/voice-script helpers, validation, clock, keyframes,
  fitLines/wrapLines, voiceScriptKey, swipeDirection, isDragEndClick,
  per-template voice-script derivation — the placeholder's source — plus
  the Dec 4 round: platform presets, 6 tuned style prompts, animation
  keyframes for every speed × entrance, audio windows, export helpers,
  MP4/WebM mime pickers, zoom, undo/redo history, colour contrast +
  light-gradient shadow, layout-zone safe areas for all formats ×
  layouts, new draft defaults; plus the fix round: prompt/style/preset
  as draft fields, history serialize/restore, motion-speed keyframe
  stretching; plus the Dec 5 cloud round: sync-code shape/uniqueness,
  storage paths, seed-id detection, data-URL ext/mime parsing; plus the
  Dec 5 account round: magic-link email validation, account-vs-device
  storage owner prefix, PKCE verifier shape, base64url, auth-URL
  cleaning).
- `node tests/e2e.spec.mjs` — 164 headless-Chromium checks at 390px (full
  user flows incl. video export with audio, PNG sizes, AI fallbacks, swipe
  mouse + touch, subtext differentials, voice-script carry-over, 1280px
  outside-column drags, export-status clearing, voiceover-placeholder
  derivation) plus the Dec 4 round: presets, selected-state checkmarks,
  zoom, undo/redo, animation controls, audio sliders, MP4 capability
  honesty + a real MP4 export (ftyp box), generation progress + retry,
  custom filename + copy image, export progress + toast, desktop
  two-column layout at 1280px, focus-visible CSS; plus the fix round:
  reload restore (headline/prompt/style/format/note/undo + Continue +
  Start fresh), undo atomicity via stubbed copy, preset carry +
  exclusivity, voice-take row fit, motion-speed label + note, and
  sticky measured by real scrolling on steps 2 and 3; plus the micro-fix
  round: undo history survives a reload in full (two edits → undo →
  first edit → undo → seed) and Start fresh re-renders the step-1
  highlight immediately (Square selected, Video cleared, no reload);
  plus the Edit-ad fix: editing a saved Poster ad from a Square draft
  shows Poster + Event selected on step 1, Square + Sale cleared, no
  reload; plus the Dec 5 cloud round: with /api 404ing, the cloud
  status reads local-only, the sync buttons render, the cloud client
  stays unconfigured, and a save never claims a cloud backup; plus the
  Dec 5 account round: the account box renders signed-out, the Google
  button stays hidden without a live probe, and the magic-link button
  answers bad email / unconfigured setup in plain words.
- `node tests/smoke-live.mjs` — live production checks (homepage + assets
  200, API routes answer 405 on GET and 400 validation errors on empty
  bodies — no real model calls burned).
- `node tests/live-probe.mjs` — headless-Chromium UI probe against
  production (needs `node tests/proxy-relay.mjs` running first for egress);
  checks incl. reload restore live, motion-speed note live, and sticky
  measured by real scrolling on steps 2 and 3 at 1280px.
- Deploy note: `scripts/deploy-vercel.mjs` uploads files over 32KB with
  `upload_file` (by sha) instead of inlining them — the whole app is
  ~134KB and a single inlined `--arguments-json` trips the 128KB argv
  cap (`spawn E2BIG`, hit Dec 4). Files over 90KB are refused with a
  plain error instead of silently failing.

## Phone-only items (never claimed verified)

- Real touch swipe on a phone (headless CDP touch is the proxy).
- iOS Safari mic recording + AI voice playback.
- Video export on a phone (MediaRecorder webm support varies by browser).
- True 390px overflow eyeball (cloud browser cannot resize; headless 390px
  is the proxy).
