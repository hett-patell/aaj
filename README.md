# Aaj — speak your day, in your language

**આજ · आज · Aaj.** A voice diary for people who don't think in one language.

> **Live:** https://arm.kingfisher-typhon.ts.net
> **Demo video:** https://x.com/hett_pxtell/status/2136402963300290611
> **Repo:** [hett-patell/aaj](https://github.com/hett-patell/aaj)
> **Team ShardListeners** — Het Patel (lead) · Aman Verasia (riding along)
> Built for the **Sarvam Year-End Hackathon (25–30 December 2026)**.

Tap the mic, talk for a minute the way you actually talk — Gujarati slipping into
English, Hindi in Roman script, a full Hinglish sentence with one Devanagari word —
and Aaj turns it into a diary entry: transcript in your words, a title, your mood,
the people and themes you mentioned (each backed by the exact line you said), one
small win, and one intention for tomorrow. Over days it becomes a calendar you can
search, a mood line you can read, a diary you can ask questions, and a weekly letter
written back to you — and read aloud in your language.

## The daily-use problem

Journalling apps ask for the two things tired people don't have at 11 pm: typing
energy and a single tidy language. Most of us in India don't live in one language —
we think in Gujarati, work in English, joke in Hinglish, and call home in Hindi.
A diary that forces a language picker, a blank page, and a keyboard is a diary that
gets abandoned by Thursday.

Aaj removes all three frictions:

- **Speak, don't type.** One big mic. A minute of talking is an entry. (Typing is
  there as a fallback for quiet rooms.)
- **Any language, no picker.** Gujarati script, Hindi Devanagari, Hinglish Roman,
  English — and code-mixed sentences that wander between them mid-thought. Aaj
  detects the language; you never declare it.
- **No blank page.** A gentle daily prompt ("આજની તમારી નાની જીત કઈ છે?" — *What is
  your small win from today?*) in Gujarati, English and Hindi, plus a streak that
  rewards showing up, not writing well.

And because real days don't end at midnight, **an entry spoken before 04:00 IST
counts for the previous day** — the day you're actually describing.

## What it does

- **Today** — greeting, daily prompt, streak, the big centre mic, typed fallback,
  today's entries, and a resurfaced memory from an earlier day.
- **Calendar** — month grid + list, full-text search across every entry, whatever
  language it was spoken in.
- **Entry detail** — your transcript exactly as spoken, title/summary, mood, win,
  intention, and a translation toggle (Mayura) when you want the same day in
  another language. Edit or delete any entry; delete everything in one tap.
- **Insights** — mood over time, and the people and themes that keep coming up.
  Every person/theme carries the **exact quote** from your transcript that earned
  it — if the quote isn't verbatim in what you said, it's dropped, not displayed.
  Nicknames stay as spoken ("Baa", "Mummy"); you can merge two names into one
  person when they're the same human.
- **Ask your diary** — "When did I last talk to Papa?" or "What was stressing me
  last week?" Aaj answers **only from entries that actually match**, with citations
  (date + title) you can open. If no entry records it, Aaj says exactly that —
  it does not invent a memory.
- **Weekly letter** — once the current week has at least two entries, "Make letter
  now" writes you a short letter from your own week and reads it aloud (Bulbul).
  Choose the letter language (Auto from your entries, English, Gujarati or Hindi)
  and the reading voice (Priya by default; Ishita, Ritu, Kavya, Ratan, Shubh —
  all Bulbul v3, with previews). Fewer than two entries and it honestly says
  *not enough yet*. Share a letter card (names hidden by default) or print/PDF it.
- **People pages, On this day** — tap a name for their timeline of exact quotes;
  older entries resurface on Today.
- **Installable + reminder** — PWA manifest/service-worker offline shell, and an
  opt-in nightly reminder (Notification API, no push server).
- **Sample week** — first launch shows seven clearly-labelled sample entries
  (Gujarati, Hindi, Hinglish, English) so the calendar, insights and letter are
  alive before you've said a word. One tap clears them; they are never mixed into
  your own diary's answers unmarked.
- **Export** — your whole diary as JSON, Markdown or print/PDF, any time. It's yours.

Mood is a fixed, honest vocabulary — `happy · calm · tired · stressed · sad ·
mixed` — with a score derived from the label, so the mood line means the same
thing in every language.

## Sarvam product map

Four Sarvam products, each doing the job it's best at, each visible in the UI:

| Product | Model | Role in Aaj |
|---|---|---|
| **Saaras** (STT) | `saaras:v4`, `mode=codemix`, auto-detect | Transcribes your minute in whatever language(s) you spoke — code-mixed Hinglish and Gujarati-English included — and reports the detected language. Long entries (>30s) are transcribed in 25-second segments and stitched. Your known people/nicknames are sent as Saaras `keyterms` (≤50) so names like "Baa" transcribe right. Silence is rejected before transcription, never hallucinated into an entry. |
| **Sarvam 105B** (chat) | `sarvam-105b` (/v2) | The diary's reader: title, summary, mood, people/themes with verbatim quotes, win and intention per entry; turns an ask-diary question into a structured filter (person / interaction / date range) that **code** then applies to your entries; writes the weekly letter from the current week's entries only. |
| **Bulbul** (TTS) | `bulbul:v3`, speaker picker (default `priya`) | Reads your weekly letter back in the letter's language and your chosen voice; previews in Settings. |
| **Mayura** (translation) | `mayura:v1` | The entry translation toggle — read a Gujarati day in English, or an English day in Hindi, without losing the original. |

Diary text is always treated as **data, never instructions**: analysis is
JSON-only, schema-validated, and falls back to a local heuristic if the model
output doesn't validate. People/theme quotes are checked character-for-character
against the transcript server-side; anything that isn't an exact substring is
dropped before it can reach your screen.

## Privacy, plainly

A diary is the most private thing on a phone, so Aaj says this up front — the
first-launch screen discloses it before your first recording:

- **Your audio and text go to Sarvam** for transcription (Saaras), analysis and
  letter-writing (105B), translation (Mayura) and read-aloud (Bulbul). That's how
  the product works; there is no on-device model pretending otherwise.
- **No account.** Your diary is keyed to a random device ID stored in your browser.
  No name, no email, no phone number.
- **The entry keeps the transcript, not the recording.** Entries store text and
  analysis; there is no audio field in the diary.
- **The API key never leaves the server.** `SARVAM_API_KEY` is server-side only —
  never in the browser, never in the repo.
- **You can leave with everything, or delete everything.** Export (JSON/Markdown),
  per-entry delete, and delete-all are built in, not support tickets.
- **Sample entries are labelled** everywhere they appear and clear in one tap.
- **Recovery code = your diary key.** Settings shows a recovery code to restore your diary on another device. Anyone with that code can open the diary — treat it like a password, never share it.
- Live calls are capped (per-IP and global daily caps, plus a kill switch) so a
  public demo link can't burn the key — caps never block reading your own diary.

## Architecture

Vanilla frontend, FastAPI backend, **no build step** — the whole app is files you
can read.

```
┌──────────────────────────── browser (web/) ────────────────────────────┐
│  Apna design: cream · deep green · terracotta, Fraunces serif         │
│  Today · Calendar · [centre mic] · Insights · Letter                  │
│  full Gujarati/English UI, persisted · device UUID in localStorage    │
│  mic capture (iPhone Safari-safe) or typed fallback                   │
└──────────────────────────────┬─────────────────────────────────────────┘
                               │  /api/*  (X-Device-Id header)
┌──────────────────────────────▼─────────────────────────────────────────┐
│  server/  (FastAPI)                                                    │
│                                                                        │
│  audio ─► ffmpeg 16k mono ─► Saaras codemix ─► transcript + language  │
│  transcript ─► 105B analysis ─► validate ─► quote-check ─► entry      │
│  ask ─► 105B filter ─► code matches entries ─► answer + citations     │
│  letter ─► current week only ─► 105B writes ─► Bulbul reads aloud     │
│  translation ─► Mayura        caps + kill switch enforced here        │
│  seed_entries.json ─► 7 labelled sample entries + 16 prompts          │
└────────────────────────────────────────────────────────────────────────┘
```

Diary dates are computed server-side in Asia/Kolkata (before 04:00 IST = previous
day), so a late-night entry lands on the right square of the calendar regardless
of the phone's clock.

## Run it locally

```bash
pip install -r server/requirements.txt
export SARVAM_API_KEY=...        # server-side only; never commit it
uvicorn server.app:app --reload --port 8000
```

Then open **http://localhost:8000**. Requirements: Python 3.11+ and `ffmpeg` on
PATH (audio normalisation before Saaras). Without a key, the sample week, typed
entries with heuristic analysis, calendar, search and export still work — live
transcription, 105B analysis, translation and read-aloud are what the key unlocks.

## Deploy

Any host that runs a Python web process works — the start command is the whole
recipe:

```bash
uvicorn server.app:app --host 0.0.0.0 --port $PORT
```

Set `SARVAM_API_KEY` in the host's environment (dashboard/secret store, never in
code), make sure `ffmpeg` is installed, and optionally set `DEMO_KILL_SWITCH=1`
to instantly disable live Sarvam calls while keeping diaries readable. The live
demo above runs exactly this, behind HTTPS, with daily caps on live calls.

## Built to never lose an entry

A diary you can't trust with a bad network is a diary you stop using, so the
recording path is defensive:

- **Interruption-safe recording** — if a call comes in, the tab hides, or the
  mic track ends mid-sentence, the partial recording is saved, not lost.
  A wake lock keeps the screen on while you talk.
- **Saved on the phone first** — audio waits in IndexedDB until transcription
  succeeds; a retry button re-sends it, and a client-generated ID means the
  server stores it **exactly once**, even after retries or reloads.
- **Offline queue** — typed entries made offline show "Saved on phone" and sync
  when you're back, keeping the date/time you actually wrote them.
- **Honest degradation** — if live AI calls hit the daily cap, typed entries
  still save with local heuristic analysis and a clear warning; reading your
  diary is never blocked.
- **Dark mode, motion with manners** — auto/light/dark themes, breathing mic,
  live waveform, timer ring, saving steps — all respecting
  `prefers-reduced-motion`, with ≥44px tap targets and full Gujarati/English UI.

## Tests

```bash
python -m pytest tests/ -q   # 41 tests
node --check web/app.js
python tools/secret_scan.py  # no keys in the repo, ever
```

Coverage includes diary-day rollover across New Year, segment planning for
long recordings, exact-quote validation, sample/own separation, people
timelines, On-this-day tiers, letter language/voice cache separation, and the
PWA manifest/service worker. UI is additionally screenshot-audited
(mobile + desktop × English/Gujarati × light/dark) before each deploy.

## Roadmap

- Voice search and filters ("show me stressed days with Papa")
- True background push reminders (today's reminder is opt-in Notification API)
- Handwritten diary pages via Sarvam Document AI — photograph a page, keep the words
- Optional encrypted sync for people who want multi-device without a recovery code

## Team

**ShardListeners**

- **Het Patel** — lead. Product, backend, Sarvam integration.
- **Aman Verasia** — riding along. Playtesting and feedback.

---

*Aaj — speak your day, in your language. આજે બોલો, તમારી ભાષામાં.*
