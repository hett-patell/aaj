<p align="center">
  <img src="assets/aaj-wordmark.png" alt="aaj — speak your day, in your language" width="420">
</p>

<p align="center">
  <strong>A voice diary for people who don't think in one language.</strong><br>
  બોલો. जियो. Remember.
</p>

<p align="center">
  <a href="https://arm.kingfisher-typhon.ts.net"><strong>Try the live demo</strong></a>
  &nbsp;·&nbsp;
  <a href="https://x.com/hett_pxtell/status/2136402963300290611">Watch the demo</a>
  &nbsp;·&nbsp;
  <a href="#how-it-works">How it works</a>
</p>

<p align="center">
  <img alt="Sarvam Year-End Hackathon" src="https://img.shields.io/badge/Sarvam-Year--End%20Hackathon-0D3825?style=flat-square">
  <img alt="Python" src="https://img.shields.io/badge/backend-FastAPI-0D3825?style=flat-square">
  <img alt="React + Vite" src="https://img.shields.io/badge/frontend-React%20%2B%20Vite-E8734A?style=flat-square">
  <img alt="Public source" src="https://img.shields.io/badge/source-public-lightgrey?style=flat-square">
</p>

---

## Your day doesn't happen in one language. Your diary shouldn't either.

You think in Gujarati, work in English, joke in Hinglish, and call home in Hindi. Sometimes all of that happens in one sentence.

Most diary apps hand you a blank page and a language picker. Aaj gives you one button.

**Tap the mic. Talk for a minute. Talk the way you actually talk.**

Aaj turns that thought into a diary entry with your original transcript, a title, mood, people and themes, one small win, and one intention for tomorrow. No translating yourself before you can remember yourself.

## A judge's first two minutes

Open the [landing page](https://arm.kingfisher-typhon.ts.net/landing). In **Try sample Ask**, search **Rohan** and open the dated original, then try **Cleopatra**: Aaj should return no evidence rather than invent a memory. **Preview sample letter** uses the same two bundled examples. Both are local, not demonstrations of a live Sarvam call.

In a separate demo diary, record a real synthetic code-mixed note, ask about something only you just introduced, and open its precise source. If recording is unavailable, type instead and keep the fallback label visible.

[Deployment, verification and rollback guide](DEPLOYMENT.md).

## How it works

1. **Speak naturally.** Mix Gujarati, Hindi, English, Hinglish, scripts, and phrases in the same recording. No language picker.
2. **Get your day back, organised.** Aaj transcribes your words and turns them into a structured entry.
3. **Find the thread later.** Search your calendar, notice mood patterns, revisit people and themes, ask your diary questions, or get a weekly letter read aloud.

## What you can do

| | |
|:--|:--|
| **Speak your day** | One-tap recording, live waveform and timer, with typed entry as a fallback. |
| **Photograph a page** | Snap a handwritten diary page; check and edit the text it reads before anything is saved. |
| **Clean copy** | Dictate a short note and keep both your exact words and a cleaned copy beside them. |
| **Calendar & search** | Browse entries by day or search across your diary, in any language. |
| **Entries that stay yours** | Original transcript, title, summary, mood, win, intention, and optional translation. Edit or delete entries whenever you want. |
| **People & themes** | See who and what keeps appearing. Every extracted person or theme is backed by the exact words you said. |
| **Ask your diary** | Ask questions about your own past. See dated original passages selected by AI or matched by keyword/date search. Open their source entries. |
| **Weekly letter** | A short letter written from the current week's entries, with language and voice choices and read-aloud. |
| **10 Indian languages + English** | Interface, weekly letter, voice preview and entry translation in all 11: English, Gujarati, Hindi, Marathi, Bengali, Tamil, Telugu, Kannada, Malayalam, Punjabi and Odia. Newer UI translations are drafts pending native-speaker review (labelled in the app); transcripts always stay verbatim. |
| **On this day** | Let older moments resurface, with clear labels for sample content. |
| **Take it with you** | Installable PWA, offline typed-entry queue, reminders, and JSON / Markdown / PDF export. |

### Built around trust

A personal diary only works if you can trust what it tells you.

- **Verbatim evidence.** People and themes are shown with quotes checked character-for-character against the transcript. If a quote isn't there, it doesn't appear.
- **Source quotes, not AI assertions.** Ask presents original transcript excerpts verified against the selected entries, with dates and source links. AI can select evidence, but its free-form answers are discarded: an exact quote alone is not proof of an interpretation. Selection can miss relevant context or entries; a no-match result means the search did not find evidence, not that the event never happened. Weekly letters are separate AI-assisted reflections, not factual recall. In date-based Ask, “last week” means the previous Monday–Sunday under the 04:00 IST diary-day boundary.
- **Your words remain yours.** Translation is optional. The original transcript is kept.
- **Honest mood tracking.** A consistent vocabulary keeps mood trends comparable over time.
- **Sample data stays labelled.** Use **Clear sample entries** on Today and confirm to remove the examples without deleting your own notes.

## The Sarvam stack

Aaj uses nine Sarvam products live, each for a specific part of the experience. Voice Agents backend groundwork is included but disabled and not counted as live.

| Product | Model | What it does |
|:--|:--|:--|
| **Saaras** | `saaras:v4` · codemix | Speech-to-text with automatic language detection for code-mixed recordings. Longer recordings are segmented and stitched. |
| **Sarvam 105B** | `sarvam-105b` | Structures diary entries, extracts quote-grounded people and themes, interprets diary questions, and writes weekly letters. |
| **Mayura** | `mayura:v1` | Translates an entry when you want to read it in another language. |
| **Document AI** | `sarvam-vision-v1` | Reads a photographed handwritten page (`content_type=handwritten`) into an editable preview; the image is never stored by Aaj. |
| **Dictate** | `dictate-v1` | Turns a ≤30s clip into a clean copy, with your people's names as vocabulary; the verbatim transcript is kept and saved, the clean copy sits beside it. |
| **Prism** | `sarvam-prism` | A probability-gated second opinion on mood (and theme scoring) during analysis; only confident probabilities override, otherwise the 105B/heuristic result stands. |
| **Bulbul** | `bulbul:v3` | Reads your weekly letter aloud in your chosen voice. |
| **Token Factory** | `embeddinggemma-2` | Semantic search: find entries by meaning, not exact words (Calendar → "Search by meaning"). Vectors cached locally, deleted with entries. |
| **Content Studio** | Dubbing API | In-app dub panel: choose a 1–60s recording, explicit voice-clone consent + retention disclosure, ~₹40/min, 20 quota units. Aaj does not store the recording; Sarvam privacy policy: content 30 days after last access by default (configurable), voice samples/models until consent withdrawal + 30 days. |
| **Voice Agents** | Outbound calling | Backend API groundwork for operator-allowlisted check-in calls with secret-authenticated transcript webhooks. Disabled by default; no in-app call UI yet. See [optional voice-agent setup](DEPLOYMENT.md#optional-voice-agent-backend-only). |

**Cowork is intentionally not integrated:** it is Sarvam's agentic workspace with no public developer API we could verify, and handing a private diary to an autonomous agent is the wrong privacy trade for this product.

Diary text is treated as data, never instructions. Model output is JSON-only, schema-validated, and checked before it reaches the interface. A local heuristic fallback handles invalid analysis output.

**Where weekly letters go.** A completed personal letter is saved as text in your diary for its Monday–Sunday week and language. Open **Letter → Saved letters** to read it again, even with a fresh browser and your recovery code. Reopening does not regenerate the letter or call Sarvam. Read-aloud audio is temporary; text is saved even if speech fails. Editing or deleting a source removes its week's saved reflections; deleting the diary removes all letters. JSON and Markdown exports include them. Sample and offline templates are marked as previews: the device can reopen them while their source entries remain unchanged, but they are not synced to your personal letter history.

## Privacy, plainly

A diary is personal. Here's what happens to your data:

- **No account required.** A random device ID stored in your browser identifies your diary. No name, email, or phone number is needed. If the browser cannot retain that identity, Aaj blocks saves until storage is available rather than acknowledging an unrecoverable diary.
- **Page photos are processed, not kept.** A photographed handwritten page is sent to Sarvam Document AI to be read and is not stored by Aaj; Sarvam states an 8-day Document AI data-retention window. You review and edit the recognised text before it becomes an entry.
- **Audio is processed, not kept as an entry.** Recordings are sent to Sarvam for transcription. Diary entries store the transcript and analysis, not the original audio. If transcription fails, a recording can remain temporarily in on-device IndexedDB for retry.
- **Sarvam processes your content.** Audio, text, and page photos you choose to submit are sent to Sarvam for transcription, clean copies, handwriting reading, analysis (including Prism mood scoring), translation, and read-aloud. Semantic search also sends your search query and uncached diary-entry text to Sarvam Embeddings only after you explicitly consent to that individual meaning search in Calendar. Ordinary keyword search does not send diary text to an embedding provider. Generated vectors are stored in Aaj's local database, scoped per device. Voice Agent calls send the configured phone number and call context to Sarvam, and the call transcript is returned to Aaj by webhook. This is disclosed before you enable these optional features.
- **Bring Your Own Key (BYOK) or server-side key.** You can enter your own Sarvam AI key in **Settings** — it stays in your browser's `localStorage`, is sent per request via `X-Sarvam-Api-Key`, and is never logged or saved in SQLite. If a host configures `SARVAM_API_KEY` on the server instead, it is never exposed to the browser or committed to the repository.
- **Export or delete whenever you want.** Your diary can be exported as JSON or Markdown, printed to PDF, or deleted entry-by-entry or all at once.
- **Recovery code matters.** Anyone with your recovery code can access your diary. Treat it like a password.
- **The public demo is capped.** Per-IP and global daily limits, plus a kill switch, protect live API usage without blocking access to existing entries.

## Under the hood

Aaj keeps the stack focused: a React + Vite + TypeScript frontend (`frontend/`, built into `frontend/dist`) and a FastAPI backend with SQLite storage (`server/`).

<p align="center">
  <img src="assets/aaj-architecture.svg" alt="Aaj architecture: voice capture, transcription, structured analysis, validation, and diary experiences" width="100%">
</p>

The browser talks to the backend through `/api/*` with an `X-Device-Id` header (and an optional `X-Sarvam-Api-Key` header in BYOK mode). Diary dates are computed server-side in `Asia/Kolkata`: an entry spoken before **04:00 IST** belongs to the previous diary day, because the day you're describing doesn't always end at midnight.

## Run it locally

**Requirements:** Python 3.11+, Node.js 20+ (to build `frontend/`), and `ffmpeg` on your PATH.

```bash
git clone https://github.com/hett-patell/aaj.git
cd aaj

pip install -r server/requirements.txt

# Build the React frontend (served by FastAPI from frontend/dist)
cd frontend && npm ci && npm run build && cd ..

# Optional: configure a server-side key, or leave unset and enter your own key in Settings (BYOK).
export SARVAM_API_KEY="your-sarvam-api-key"

# First install only (creates a new, empty database at server/aaj.db).
python -m server.provision
uvicorn server.app:app --reload --port 8000
```

Open [http://localhost:8000](http://localhost:8000).

Without an API key (neither `SARVAM_API_KEY` nor a BYOK key in Settings), you can still explore the sample week, create typed entries, browse the calendar, search, and export. Live transcription, model analysis, translation, and read-aloud require a Sarvam AI key.

## Deploy

Run the app with any host that supports a Python web process:

```bash
uvicorn server.app:app --host 0.0.0.0 --port $PORT
```

Deploy the matching production React bundle (not the legacy static fallback). See [deployment and rollback](DEPLOYMENT.md). Set `AAJ_PREVIEW_SECRET` to a stable random string in production (especially when running in BYOK mode without `SARVAM_API_KEY`), point `AAJ_DB_PATH` at persistent storage, and make sure `ffmpeg` is installed. Optionally set `SARVAM_API_KEY` in the host's environment or secret manager, or leave it blank so each visitor supplies their own key in Settings (BYOK). Set `DEMO_KILL_SWITCH=1` to disable live Sarvam calls while keeping existing diaries readable. Individual products can be turned off with `AAJ_DOCAI_ENABLED=0`, `AAJ_DICTATE_ENABLED=0`, `AAJ_PRISM_ENABLED=0`, or `AAJ_EMBED_ENABLED=0` (enabled by default). Dubbing is off unless `AAJ_DUB_ENABLED=1`. A photo preview counts as 2 units against the daily caps; dubbing and voice-agent calls count 20. See `.env.example` for all environment variables.

### Persistent diary storage

Provisioning is deliberate, not an automatic part of starting the web service.
For a **new installation only**, ensure the intended persistent volume and its
parent directory already exist and are writable by Aaj's service account; then
run `python -m server.provision` with that service's `AAJ_DB_PATH`. It refuses
to overwrite an existing file or marker. Never run it on every deployment,
boot, or when an existing diary appears empty.

An existing pre-identity Aaj database upgrades in place on startup. Aaj records
a random database identity inside SQLite and a matching `<db>.identity`
companion file. Keep both with the deployment; in production, pin the identity
printed by provisioning (or read from the verified companion after first
upgrade) in `AAJ_DB_EXPECTED_ID` in configuration **outside the volume**. This
also detects a wrong volume carrying its own otherwise matching pair. The
normal service will never recreate a missing SQLite file or migrate an
unrecognized database. It returns HTTP 503 for unavailable storage and checks
both the identity and the selected file on each open.

If an entire volume is missing at startup, or a file has been replaced while
Aaj is running, restore the intended volume/database and restart Aaj. For an
intentional verified restore, use a consistent SQLite backup with its matching
identity companion. If the companion was lost, check the restored database
and use `python -m server.provision --adopt-existing` on the intended existing
file; never use this to bypass an identity mismatch. A pre-identity backup needs
a deliberate migration/restore plan. Keep your backup separate from production
and verify it before restarting. See [release checklist](DEPLOYMENT.md).

Edits require the entry's returned `revision` as `expected_revision` in
`PATCH /api/entries/{id}`. A stale draft receives 409 with the current owned
entry for comparison; outdated clients without a revision receive 428 and
must reload before editing.

## Honest status: handwritten pages

Document AI handwriting support is implemented against Sarvam's documented API and covered by mocked tests (job submit/poll/results, caps, type/size guards, delete-generation race, editable preview). It has **not yet been verified against a real handwritten Gujarati/Hindi/English diary page** — that gate still needs a real page photographed and checked (>90% words correct, names/dates intact) before accuracy claims are made. The preview-and-edit step exists precisely so misread words are caught before saving. The page-language picker offers all 11 languages, but none has been measured on real handwriting yet.

## Reliability is part of the product

- Interrupted recordings are saved when the tab hides, the microphone track ends, or recording errors occur.
- Pending audio stays in IndexedDB until a confirmed save or deliberate discard. A refused long recording can be downloaded and split instead of losing its tail. Retries reuse their original diary and client-generated ID; stale captures cannot move into a different diary.
- Offline typed entries queue locally and sync when the connection returns. Pending deletions are reconciled before uploads; queued rows cannot silently reappear after deletion. Edit conflicts preserve the draft for deliberate reconciliation.
- Silence is rejected before transcription.
- Rate limits degrade gracefully. Typed entries and diary reading remain available.
- Reduced-motion preferences are respected, and interactive targets are designed for touch.

## Checks

```bash
cd frontend && npm run build && cd ..
python -m pytest tests/ -q
python tools/secret_scan.py
```

The test suite covers diary-day rollover, long-recording segmentation, exact-quote validation, sample/own-entry separation, people timelines, weekly letter caching, BYOK isolation/verification, React frontend route/i18n integrity, and PWA behaviour.

## Team

**ShardListeners**

- **Het Patel** — Lead · Product, backend, and Sarvam integration
- **Aman Verasia** — Playtesting and feedback

Built for the **Sarvam Year-End Hackathon · 25–30 December 2026**.

---

<p align="center">
  <strong>aaj</strong><br>
  <em>Speak your day, in your language.</em><br>
  આજે બોલો, તમારી ભાષામાં.
</p>
