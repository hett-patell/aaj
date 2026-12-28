# Brief: redesign mockups for Aaj

Aaj ("today") is a voice diary for people who don't think in one language. Tap one mic, talk for about a
minute in any mix of Gujarati, Hindi, Hinglish, English and more. You get back your exact words, a title, a mood,
people and themes (each backed by a verbatim quote), one win, one intention for tomorrow, and a weekly
letter. Audience: Indians whose single day spans three languages. The feeling is "apna": familiar, from home,
not clinical, not a health dashboard. No account. The recording is transcribed and never stored. Entries before
4 am count for the previous day. Works in 10 Indian languages and English.

See `current/today.png` for today's live look: cream paper, serif headings, green and terracotta, a stack of
same-shaped rounded cards. The owner wants something NEW. Do not hand that look back.

## What each mockup is
One HTML file, `<your folder>/NN-short-name.html`, linking `../kit.js` (`<script src="../kit.js"></script>` before
your own script). Read `kit.js`: it holds all sample content plus the mic and quote behaviours. Use its content; do
not invent testimonials, user counts, awards or prices.

Every page has these six parts IN THIS ORDER, each a full-width top-level element with the attribute shown. The owner
will mix parts between mockups, so the attributes must be exact:

1. `data-part="hero"`   nav (Aaj, How it works, Privacy, Open Aaj) + headline + one working `[data-mic]` button with
   `[data-live]` and `[data-timer]`. The design's big idea lives here.
2. `data-part="entry"`  AAJ.entry: transcript in `[data-transcript]` (plain text only), tag buttons with `data-quote`, win,
   intention, mood. The message: every tag shows the line you really said.
3. `data-part="week"`   the seven days of AAJ.week with date, title and mood. Invent a form that suits the concept.
4. `data-part="ask"`    AAJ.ask: question, answer, cited quote; and the honest "No entry records that."
5. `data-part="letter"` AAJ.letter, with a Listen button.
6. `data-part="app"`    the product itself: the Today screen as a phone (about 390px wide) and, beside it on wide screens, one more app
   screen (calendar or insights). Has greeting, prompt, mic, a typing option, "Photograph a page", recent entries, and tab
   bar: Today, Calendar, mic, Insights, Letter. This must look buildable, and be calmer than the hero.
Then a short footer with the privacy facts.

First element inside `<head>` after the charset: `<title>` = the concept's name, and
`<meta name="concept" content="One sentence describing the idea, under 140 characters">`.

## Design rules
- Follow the design skill: a distinct point of view per mockup, drawn from the subject's world. Ten recolours of one layout is a
  failure: vary structure, type, imagery, density and how the mic works.
- Avoid: cream + serif + terracotta; near-black + one neon accent; newspaper hairlines; identical rounded cards; purple
  gradients; ALL-CAPS tracked eyebrow labels; monospace labels; 01/02/03; one coloured or italic word in a headline;
  arrows after link text; emoji as icons; stock Indian clichés used as decoration (Taj, elephants, random mandalas).
- Draw imagery with inline SVG/CSS, few confident shapes. No external images. Fonts only from Google Fonts, and always load a face
  that covers Gujarati and Devanagari (Baloo Bhai 2, Hind Vadodara, Mukta Vaani, Noto Sans/Serif Gujarati and Devanagari, Anek
  Gujarati/Devanagari, Rasa, Yatra One, Kumar One, Farsan, Mogra, Modak, Khand, Rajdhani, Tiro Devanagari). Never letter-space Indic text.
- Works from 360px to 1440px with no sideways scroll. Visible focus, 44px targets, 4.5:1 body text contrast,
  prefers-reduced-motion respected. Everything visible at load, nothing waiting for scroll. No vh-based heights except on the hero (cap them).
- Plain, specific copy in sentence case. Mark sample content once, small.
- Self-contained: inline CSS and JS, no frameworks, no build.
