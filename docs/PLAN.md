# Aaj — Status and Improvement Plan

**Project:** Aaj, a multilingual voice diary for the Sarvam Year-End Hackathon.
**Deadline:** 30 December 2026, 00:00 IST (29 December is the last full build day).
**Rollback point:** commit `ff95fcb` (minimal redesign, live-verified 25 Dec 2026).
No git tag tool was available through the GitHub helper, so this commit hash
is the recorded rollback point. Live: https://arm.kingfisher-typhon.ts.net

## Priorities

1. Protect the live demo and never lose an entry.
2. Make the nightly recording moment feel like a journal.
3. Add People pages, Share letter card, and On this day.

## Phase 0 — checks (done 25 Dec 2026)

- Chat migrated to `sarvam-105b` on `POST /v2/chat/completions`, verified with
  a live minimal call. `reasoning_effort: "none"` is required or reasoning can
  consume `max_tokens` and return empty content; `sarvam-105b-conversations`
  on /v2 is the fallback. `/v1` is legacy per Sarvam deprecations docs.
- TTS: Het chose Priya's voice. `priya` is a `bulbul:v3` speaker (verified
  gu-IN + en-IN live), so the model is pinned explicitly to `bulbul:v3`
  (v4-flash personas were also tested; Priya won). Letter text is chunked at
  900 chars, inside the v3 2,500-char REST limit.
- Saaras `keyterms`: own people/nicknames (≤50, ≤64 chars) sent as a
  JSON-encoded form field on `saaras:v4`; accepted live (200).
- New Year rollover unit-tested: 1 Jan before 04:00 IST counts as 31 Dec;
  streak and Mon–Sun week bounds cross the year correctly.
- Offline entries keep written date/time (`written_at` + explicit diary
  date), not sync time.
- Recovery code in Settings (show/copy/restore device ID). Treat as password.
- Editing/deleting/merging invalidates cached letter text and TTS audio.
- Rate cap: clear message; typed entries still save (heuristic analysis),
  Ask/Letter degrade gracefully, audio shows the limit message.
- Privacy wording covers Sarvam processing and on-device IndexedDB retention
  of a failed recording until transcription succeeds.

## Phase 1 — robustness (done 25 Dec 2026)

- Recording interruption (tab hidden, track ended, recorder error) saves the
  partial recording; screen wake lock while recording where supported.
- Recording kept in IndexedDB until transcription succeeds, then deleted;
  retry reuses the same `client_id`; server dedupes on
  `(device_id, client_id)` so an entry exists exactly once.
- Silence guard (RMS after normalisation) — silence creates no entry.
- Segment joins de-duplicate repeated boundary phrases; segment planning
  unit-tested at 25/29/31/180s. Loudnorm normalisation retained for
  noisy/quiet rooms.
- Ask/Letter: loading, failure with retry, no-entry and rate-limit states;
  samples fully separate from own entries in Ask, Letter, Insights, streak.
- iPhone Safari: safe-area bottom bar, modal scroll lock (entry + privacy),
  keyboard scroll-into-view via visualViewport.
- Offline typed queue: Saved on phone → syncing on reconnect → Synced,
  exactly once via `client_id`.

## Phase 2 — UI (done 25 Dec 2026)

Dark mode via colour tokens (auto system + manual auto/light/dark toggle,
persisted), recording experience (breathing mic, analyser live waveform,
timer ring, Listening→Understanding→Saved steps, success tick),
entry-detail tap-tag quote highlighting + segmented translation toggle,
hero gradient/texture + time-of-day greeting, illustrated empty states,
3-step onboarding inside privacy disclosure, screen/prompt/skeleton/toast
motion, reduced-motion respected, tap targets ≥44px.

## Phase 3 — features (done 25 Dec 2026)

People pages (tap a name in Insights, entry detail, or Today cards →
timeline with dates, exact quotes, mood, entry links, merge integration,
sample/own separation), Share letter card (canvas PNG preview = exact
shared image, excerpt picker, names hidden by default, download + Web
Share, no auto-post), On this day (year/month/week tiers, own before
sample, labelled, new-user fallback), weekly insight sentence with
claims linked to entries. Later: multi-language letter, voice picker,
voice search/filters, reminder/PWA, PDF export. Skip streak freeze.

## Release routine

Ship one phase at a time; after each deploy run tests, secret scan, one
real-voice entry + Ask, check live link on iPhone + one other device, roll
back to the recorded commit if the core flow fails. Daily commit + social
post for hackathon streak/points.
