# Redesign status (paused 28 December 2026)

**Where it stands:** 25 mockups made (Claude 10, Gemini 10, Muse 5). The owner liked Bandhani, Tear-off calendar and
Side A, Side B. Those were blended into **Tied days** (`claude/11-tied-days.html`). It is NOT approved yet. No app code has changed.

**Look at it:** open `index.html` here, or https://claude.ai/artifact/XnmJxgp4zT9MxEPnkV5L4u

**The idea:** calendar = structure (one page per day), bandhani = voice and colour (the date is tied in dots that ripple while
you talk; better days get wider knots), cassette = listening back (the weekly letter).
Crimson #8c0f35, deep #4f051c, marigold #ffc72e, green #0b6149, white. Khand for headings, Hind Vadodara for text, Mukta for Hindi numerals
(Khand and Hind Vadodara draw Hindi digits as Latin ones).

**Next, once approved:**
1. Build it in `frontend/` on a new branch: Landing, Today, Calendar, Insights, Letter, Person, Settings.
2. Design what the mockup does not cover: dark mode, all interface languages, and recording, error and empty states.
3. Fix the live bug: the main record button on Today shows the raw text "micIdle".
4. Open a pull request. The live site changes only after merge and deploy.

**Base:** branch from `main` at or after a76c9a1 (backend hardening, PR #28, is merged).

Rebuild thumbnails and the gallery list with `python3 build_gallery.py`.
