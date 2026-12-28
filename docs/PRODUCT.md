# Aaj — Product Notes

**Aaj — speak your day, in your language.**
Team ShardListeners · Sarvam Year-End Hackathon (25–30 December 2026) ·
Repo: hett-patell/aaj · Live: https://arm.kingfisher-typhon.ts.net

## The problem

Daily journalling has proven value — reflection, memory, noticing patterns in
mood and relationships — and terrible retention. The failure is rarely motivation;
it's friction at the exact moment of use:

1. **Typing at night.** The natural diary moment is the end of the day, when
   energy is lowest. A keyboard and a blank page lose to the pillow.
2. **One-language assumption.** Diary and notes apps assume you write in the
   language you selected in settings. In India, a single day is lived across
   Gujarati at home, English at work, Hinglish with friends, Hindi on the phone
   with family — often inside one sentence. Forcing a language picker (or worse,
   silently mangling code-mixed speech) makes the entry feel like homework in
   someone else's voice.
3. **No payoff for showing up.** A list of past entries doesn't reward the habit.
   The value — *who keeps appearing in my days? when did my mood dip? what did I
   actually do last month?* — stays locked in unstructured text.

## The product

Aaj is a voice-first diary with one rule: **talk the way you talk.** One tap on
the centre mic, about a minute of speech in any language or mixture, and the day
is captured as a structured entry — verbatim transcript, detected language, title,
summary, mood, people, themes, one win, one intention. Typing is a first-class
fallback, not the main road.

Design is **apna** — warm and familiar rather than clinical: sunlit cotton paper,
deep emerald ink and marigold brass, with sindoor red kept for recording; a
lamplight dark theme; Newsreader serif headlines; and a bottom dock with the mic
in the centre where a thumb already rests. The interface is available in English
and 10 Indian languages, and the choice is remembered.
The diary should feel like a notebook from home, not a health dashboard.

### Core loop

**Prompt → speak → entry → streak.** A daily prompt in Gujarati/English/Hindi
(16 in rotation: small wins, people who helped, what your body is saying, one
sentence to your future self) removes the blank page. The streak rewards showing
up. An entry spoken **before 04:00 IST counts for the previous day** — the diary
day follows the lived day, not the calendar's midnight.

### Surfaces

- **Today** — greeting, prompt, streak, mic, typed fallback, today's entries, a
  resurfaced memory.
- **Calendar** — month grid, list, search across all entries and languages.
- **Entry** — transcript as spoken, analysis, Mayura translation toggle,
  edit/delete.
- **Insights** — mood line; people and themes ranked by how often they appear.
- **Letter** — ask-your-diary box, and the weekly letter with Bulbul read-aloud.

### The trust mechanics (the actual product)

A diary that summarises you is only useful if you believe it. Three rules carry
that trust, and they are enforced in code, not promised in copy:

1. **Quote-grounded tags.** Every person and theme on an entry is
   `{name, quote}`, where the quote must be an **exact substring of the
   transcript**. The server drops anything that isn't verbatim. Tap a person, see
   the line you actually said. Nicknames stay as spoken ("Baa", "Mummy"); a merge
   action lets the user unify two names for the same person.
2. **Fixed mood vocabulary.** `happy · calm · tired · stressed · sad · mixed`,
   with the numeric score derived from the label. No free-form mood poetry that
   means something different every day; the mood line stays comparable across
   languages and months.
3. **Ask answers only from matched entries.** A question is turned into a
   structured filter (person, interaction, date range, latest/all) that **code**
   applies to the diary; the answer is composed from matched entries only, with
   citations. No match produces an explicit *"no entry records that"* — Aaj would
   rather admit a gap than invent a memory.

The **weekly letter** follows the same discipline: current week's entries only,
a minimum of two (below that, an honest *not enough yet*), generated on demand
with "Make letter now", and read aloud by Bulbul in the letter's language. It is
a mirror of the week you described, not advice from a stranger.

### Sample week

First launch is never empty: 15 labelled **Sample** entries across the last
two weeks — Gujarati script, Hindi Devanagari, Hinglish Roman, English; moods
from stressed to happy; recurring people (Baa, Mummy, Rohan) and themes (family,
work, food) so Insights and the letter demonstrate themselves. Samples are marked
everywhere, excluded from the user's own answers unless included deliberately,
and clearable in one tap.

## Why Sarvam, why now

Aaj is only possible because the language stack finally matches how India speaks:

- **Saaras (`saaras:v4`, codemix, auto-detect)** hears code-mixed speech as it is
  spoken and reports the language — no picker, no penalty for switching mid-sentence.
  Entries over 30 seconds are transcribed in 25-second segments and stitched, so a
  long, wandering entry works as well as a short one.
- **Sarvam 105B** reads each entry into structure (title, mood, quote-grounded
  people/themes, win, intention), converts questions into filters, and writes the
  weekly letter — JSON-only, schema-validated, with heuristic fallback, and diary
  text treated strictly as data.
- **Mayura** makes any day readable in another language without replacing the
  original words.
- **Bulbul** gives the letter a voice in the user's own language — the diary
  talks back.

Four products, one daily habit. Each is visible in the UI at the moment it works.

## Privacy posture

A diary earns use by being plain about where words go:

- **First-launch disclosure**, before the first recording: audio and text are sent
  to Sarvam for transcription, analysis, translation and read-aloud.
- **No account** — a random device ID in the browser keys the diary. No name,
  email or phone number is collected.
- **Transcript kept, recording not** — entries store text and analysis; there is
  no audio field.
- **Bring Your Own Key (BYOK) or server-side key** — users can paste their own
  Sarvam AI key in Settings (`X-Sarvam-Api-Key`, stored only in browser
  `localStorage`, forwarded per request over HTTPS, and never logged or saved in
  SQLite). When a host configures a shared server-side `SARVAM_API_KEY`, daily
  live-call caps and a kill switch protect the public demo without locking anyone
  out of their own entries.
- **Export (JSON/Markdown), per-entry delete, delete-all** are product features,
  not support flows.

## Who it's for

- The Gujarati/Hindi speaker who journals in their head on the commute and never
  writes it down.
- The migrant professional whose day spans three languages and two cities, and
  whose mother tongue is the one their notes app handles worst.
- Anyone who has abandoned a diary app by the second week — Aaj asks for sixty
  seconds of talking, which is a habit that survives tired days.

## Non-goals (for now)

- Not a therapist, coach or medical product: no diagnosis, no advice, no mood
  "treatment". The letter reflects; it does not prescribe.
- Not social: no sharing feed, no friends, no public entries. A diary's value is
  that nobody else reads it.
- Not a general notes app: one entry shape, one daily rhythm, done well.

## Success looks like

- A user speaks an entry on **5+ days in their first week** without being nagged.
- Entries arrive in **more than one language per user** — proof the any-language
  promise is being used, not just admired.
- Ask-diary questions get **cited answers users open**, and the no-match answer is
  trusted rather than retried in disbelief.
- The weekly letter gets **played**, not just generated.

## Roadmap

- **Near:** more Indian languages in prompts/UI; person pages (every mention of
  Baa, in her quotes); anniversary resurfacing ("one year ago today").
- **Later:** optional account + sync across devices with the same export/delete
  guarantees; on-device capture queue for offline speaking; gentle streak repair
  (a missed day is a rest day, not a failure).
- **Always:** quote-grounding, honest no-match answers, and the 04:00 rule stay.
  They are the product.

---

*Aaj — speak your day, in your language. આજે બોલો, તમારી ભાષામાં.*
