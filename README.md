<p align="center">
  <img src="docs/assets/aaj-wordmark.svg" alt="aaj — speak your day, in your language" width="720">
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
  <img alt="Sarvam Year-End Hackathon" src="https://img.shields.io/badge/Sarvam-Year--End%20Hackathon-1E4D3B?style=flat-square">
  <img alt="Python" src="https://img.shields.io/badge/backend-FastAPI-1E4D3B?style=flat-square">
  <img alt="Vanilla JavaScript" src="https://img.shields.io/badge/frontend-vanilla%20JS-E07856?style=flat-square">
  <img alt="License" src="https://img.shields.io/badge/license-see%20repository-lightgrey?style=flat-square">
</p>

---

## Your day doesn't happen in one language. Your diary shouldn't either.

You think in Gujarati, work in English, joke in Hinglish, and call home in Hindi. Sometimes all of that happens in one sentence.

Most diary apps hand you a blank page and a language picker. Aaj gives you one button.

**Tap the mic. Talk for a minute. Talk the way you actually talk.**

Aaj turns that thought into a diary entry with your original transcript, a title, mood, people and themes, one small win, and one intention for tomorrow. No translating yourself before you can remember yourself.

## How it works

1. **Speak naturally.** Mix Gujarati, Hindi, English, Hinglish, scripts, and phrases in the same recording. No language picker.
2. **Get your day back, organised.** Aaj transcribes your words and turns them into a structured entry.
3. **Find the thread later.** Search your calendar, notice mood patterns, revisit people and themes, ask your diary questions, or get a weekly letter read aloud.

## What you can do

| | |
|:--|:--|
| **Speak your day** | One-tap recording, live waveform and timer, with typed entry as a fallback. |
| **Calendar & search** | Browse entries by day or search across your diary, in any language. |
| **Entries that stay yours** | Original transcript, title, summary, mood, win, intention, and optional translation. Edit or delete entries whenever you want. |
| **People & themes** | See who and what keeps appearing. Every extracted person or theme is backed by the exact words you said. |
| **Ask your diary** | Ask questions about your own past. Answers link back to matching entries instead of inventing memories. |
| **Weekly letter** | A short letter written from the current week's entries, with language and voice choices and read-aloud. |
| **On this day** | Let older moments resurface, with clear labels for sample content. |
| **Take it with you** | Installable PWA, offline typed-entry queue, reminders, and JSON / Markdown / PDF export. |

### Built around trust

A personal diary only works if you can trust what it tells you.

- **Verbatim evidence.** People and themes are shown with quotes checked character-for-character against the transcript. If a quote isn't there, it doesn't appear.
- **No invented memories.** Ask-your-diary answers are grounded in matching entries and include date/title references. No match means Aaj says so.
- **Your words remain yours.** Translation is optional. The original transcript is kept.
- **Honest mood tracking.** A consistent vocabulary keeps mood trends comparable over time.
- **Sample data stays labelled.** The first-launch sample week demonstrates the experience and can be cleared in one tap.

## The Sarvam stack

Aaj uses four Sarvam products, each for a specific part of the experience.

| Product | Model | What it does |
|:--|:--|:--|
| **Saaras** | `saaras:v4` · codemix | Speech-to-text with automatic language detection for code-mixed recordings. Longer recordings are segmented and stitched. |
| **Sarvam 105B** | `sarvam-105b` | Structures diary entries, extracts quote-grounded people and themes, interprets diary questions, and writes weekly letters. |
| **Mayura** | `mayura:v1` | Translates an entry when you want to read it in another language. |
| **Bulbul** | `bulbul:v3` | Reads your weekly letter aloud in your chosen voice. |

Diary text is treated as data, never instructions. Model output is JSON-only, schema-validated, and checked before it reaches the interface. A local heuristic fallback handles invalid analysis output.

## Privacy, plainly

A diary is personal. Here's what happens to your data:

- **No account required.** A random device ID stored in your browser identifies your diary. No name, email, or phone number is needed.
- **Audio is processed, not kept as an entry.** Recordings are sent to Sarvam for transcription. Diary entries store the transcript and analysis, not the original audio. If transcription fails, a recording can remain temporarily in on-device IndexedDB for retry.
- **Sarvam processes your content.** Audio and text are sent to Sarvam for transcription, analysis, translation, and read-aloud. This is disclosed before your first recording.
- **API keys stay on the server.** `SARVAM_API_KEY` is never exposed to the browser or committed to the repository.
- **Export or delete whenever you want.** Your diary can be exported as JSON or Markdown, printed to PDF, or deleted entry-by-entry or all at once.
- **Recovery code matters.** Anyone with your recovery code can access your diary. Treat it like a password.
- **The public demo is capped.** Per-IP and global daily limits, plus a kill switch, protect live API usage without blocking access to existing entries.

## Under the hood

Aaj keeps the stack deliberately small: a vanilla frontend, a FastAPI backend, and no frontend build step.

```mermaid
flowchart TD
    A["Your voice"] --> B["Audio normalisation · ffmpeg"]
    B --> C["Saaras · codemix transcription"]
    C --> D["Original transcript"]
    D --> E["Sarvam 105B · structured analysis"]
    E --> F["Schema + exact-quote validation"]
    F --> G["Your diary entry"]
    G --> H["Calendar · Insights · Ask"]
    G --> I["Weekly letter"]
    I --> J["Bulbul · read aloud"]
    G --> K["Mayura · optional translation"]
```

The browser talks to the backend through `/api/*` with an `X-Device-Id` header. Diary dates are computed server-side in `Asia/Kolkata`: an entry spoken before **04:00 IST** belongs to the previous diary day, because the day you're describing doesn't always end at midnight.

## Run it locally

**Requirements:** Python 3.11+ and `ffmpeg` on your PATH.

```bash
git clone https://github.com/hett-patell/aaj.git
cd aaj

pip install -r server/requirements.txt

# Keep this key on the server. Never put it in frontend code.
export SARVAM_API_KEY="your-sarvam-api-key"

uvicorn server.app:app --reload --port 8000
```

Open [http://localhost:8000](http://localhost:8000).

Without an API key, you can still explore the sample week, create typed entries, browse the calendar, search, and export. Live transcription, model analysis, translation, and read-aloud require the key.

## Deploy

Run the app with any host that supports a Python web process:

```bash
uvicorn server.app:app --host 0.0.0.0 --port $PORT
```

Set `SARVAM_API_KEY` in the host's environment or secret manager, and make sure `ffmpeg` is installed. Set `DEMO_KILL_SWITCH=1` to disable live Sarvam calls while keeping existing diaries readable.

## Reliability is part of the product

- Interrupted recordings are saved when the tab hides, the microphone track ends, or recording errors occur.
- Audio stays in IndexedDB until transcription succeeds. Retries reuse a client-generated ID, and the server deduplicates it so an entry is stored exactly once.
- Offline typed entries queue locally and sync when the connection returns.
- Silence is rejected before transcription.
- Rate limits degrade gracefully. Typed entries and diary reading remain available.
- Reduced-motion preferences are respected, and interactive targets are designed for touch.

## Checks

```bash
python -m pytest tests/ -q
node --check web/app.js
python tools/secret_scan.py
```

The test suite covers diary-day rollover, long-recording segmentation, exact-quote validation, sample/own-entry separation, people timelines, weekly letter caching, and PWA behaviour.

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
