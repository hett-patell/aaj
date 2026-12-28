"""Offline heuristic analysis for Aaj.

Used when no Sarvam key is configured, the kill switch is on, or the
105B analysis call fails / returns invalid JSON. Also owns validation of
model/seed analysis: mood enum, and people/themes as {name, quote} where
quote MUST be an exact substring of the transcript or the item is dropped.
"""

from __future__ import annotations

import math
import re

MOOD_SCORES = {
    "happy": 2,
    "calm": 1,
    "mixed": 0,
    "tired": -1,
    "stressed": -1,
    "sad": -2,
}
MOOD_LABELS = tuple(MOOD_SCORES)

_MOOD_SYNONYMS = {
    "joyful": "happy", "great": "happy", "good": "happy", "positive": "happy",
    "excited": "happy", "grateful": "happy", "proud": "happy",
    "peaceful": "calm", "relaxed": "calm", "okay": "calm", "ok": "calm",
    "neutral": "mixed", "average": "mixed", "fine": "mixed",
    "exhausted": "tired", "sleepy": "tired", "low-energy": "tired",
    "anxious": "stressed", "overwhelmed": "stressed", "tense": "stressed",
    "worried": "stressed", "angry": "stressed", "frustrated": "stressed",
    "down": "sad", "unhappy": "sad", "lonely": "sad", "negative": "sad",
}


def normalise_mood(label, score=None) -> tuple[str, int]:
    """Return (mood_label in enum, derived score). Score is always derived
    from the label so the two can never disagree."""
    text = str(label or "").strip().lower()
    if text in MOOD_SCORES:
        return text, MOOD_SCORES[text]
    if text in _MOOD_SYNONYMS:
        label2 = _MOOD_SYNONYMS[text]
        return label2, MOOD_SCORES[label2]
    if isinstance(score, (int, float)) and not isinstance(score, bool) and math.isfinite(score):
        s = max(-2, min(2, int(round(score))))
        by_score = {2: "happy", 1: "calm", 0: "mixed", -1: "tired", -2: "sad"}
        return by_score[s], s
    return "mixed", 0


# ---------------------------------------------------------------------------
# Language detection (script first, then romanised-language hints)
# ---------------------------------------------------------------------------
_ROMAN_GU = {"aaje", "aaj", "kem", "chhe", "che", "mane", "tame", "bhai",
             "bahu", "saras", "kale", "kaale", "ghar", "jau", "javanu",
             "khadhu", "piva", "su", "shu", "nahi", "nathi", "hase", "hatu"}
_ROMAN_HI = {"aaj", "kal", "bahut", "accha", "acha", "mera", "meri", "mujhe",
             "hai", "tha", "thi", "ghar", "khaana", "khana", "dost", "yaar",
             "kaam", "subah", "shaam", "raat", "neend", "thak", "gaya", "gayi"}


# Script ranges for the Bulbul/Mayura language set. Devanagari is shared
# by Hindi and Marathi: typed text defaults to Hindi here (the client sends
# mr-IN explicitly when the user selects Marathi; voice uses Saaras).
_SCRIPT_RANGES = [
    ("\u0a80", "\u0aff", "gu-IN"), ("\u0980", "\u09ff", "bn-IN"),
    ("\u0a00", "\u0a7f", "pa-IN"), ("\u0b00", "\u0b7f", "od-IN"),
    ("\u0b80", "\u0bff", "ta-IN"), ("\u0c00", "\u0c7f", "te-IN"),
    ("\u0c80", "\u0cff", "kn-IN"), ("\u0d00", "\u0d7f", "ml-IN"),
    ("\u0900", "\u097f", "hi-IN"),
]
_PUNCT_DANDA = {"\u0964", "\u0965"}  # । ॥ are shared across Indic scripts


def detect_language(text: str) -> str:
    counts: dict[str, int] = {}
    for c in text:
        if c in _PUNCT_DANDA:
            continue
        for lo, hi, code in _SCRIPT_RANGES:
            if lo <= c <= hi:
                counts[code] = counts.get(code, 0) + 1
                break
    latin = sum(1 for c in text if c.isascii() and c.isalpha())
    indic_total = sum(counts.values())
    if counts and (latin == 0 or indic_total >= 3 or indic_total * 5 >= latin):
        return max(counts, key=lambda k: counts[k])
    if latin:
        words = set(re.findall(r"[a-z']+", text.lower()))
        gu_hits = len(words & (_ROMAN_GU - _ROMAN_HI))
        hi_hits = len(words & (_ROMAN_HI - _ROMAN_GU))
        if gu_hits >= 2 and gu_hits >= hi_hits:
            return "gu-IN"
        if hi_hits >= 2:
            return "hi-IN"
        return "en-IN"
    return "en-IN"


# ---------------------------------------------------------------------------
# Quote-validated people / themes
# ---------------------------------------------------------------------------
def validate_tagged(items, transcript: str, limit: int = 8) -> list[dict]:
    """Normalise people/themes to [{name, quote}]; drop any item whose
    quote is not an exact substring of the transcript."""
    out: list[dict] = []
    seen: set[str] = set()
    if not isinstance(items, list):
        return out
    for item in items:
        if isinstance(item, dict):
            name = str(item.get("name") or "").strip()[:60]
            quote = str(item.get("quote") or "").strip()
        elif isinstance(item, str):
            name = item.strip()[:60]
            quote = name
        else:
            continue
        if not name or not quote:
            continue
        if quote not in transcript:
            continue  # exact-substring rule: ungrounded tags are dropped
        key = name.casefold()
        if key in seen:
            continue
        seen.add(key)
        out.append({"name": name, "quote": quote[:300]})
        if len(out) >= limit:
            break
    return out


def _sentences(text: str) -> list[str]:
    parts = re.split(r"(?<=[.!?।\n])\s+", text.strip())
    return [p.strip() for p in parts if p.strip()]


def _sentence_with(text: str, needle: str) -> str:
    for sent in _sentences(text):
        if needle in sent:
            return sent[:300]
    return needle


# ---------------------------------------------------------------------------
# Heuristic analysis
# ---------------------------------------------------------------------------
def _find_term(word: str, text: str, exact_ascii: bool = True) -> re.Match | None:
    """Match a keyword/person term without matching inside unrelated words
    (e.g. 'mom' inside 'moment', 'bus' inside 'busy', 'બા' inside 'બાળપણ',
    or Devanagari/Gujarati matras triggering mid-word matches like 'निशांत')."""
    if word.isascii():
        pat = (rf"(?<![A-Za-z0-9_]){re.escape(word)}(?![A-Za-z0-9_])(?!['’]t\b)"
               if exact_ascii else rf"(?<![A-Za-z0-9_]){re.escape(word)}")
        return re.search(pat, text, flags=re.IGNORECASE)
    # Python's \w treats Indic vowel signs/matras, viramas, and anusvaras as \W,
    # so include the Indic script blocks explicitly (excluding dandas \u0964-\u0965).
    left = r"(?<![\w\u0900-\u0963\u0966-\u0DFF])"
    if len(word) <= 2:
        return re.search(
            rf"{left}{re.escape(word)}(?=(?:\s|$|[.,!?।\n\"'”’)]|(?:ને|એ|ની|નું|નો|ના|થી|માં|ે)(?:\s|$|[.,!?।\n])))",
            text,
        )
    return re.search(rf"{left}{re.escape(word)}", text)


_MOOD_WORDS = {
    "happy": ["happy", "great", "wonderful", "excited", "grateful", "proud",
              "ખુશ", "મજા", "સરસ", "ખુશી", "khush", "maja", "saras",
              "खुश", "मज़ा", "मजा", "बढ़िया", "khushi"],
    "calm": ["calm", "peaceful", "relaxed", "શાંત", "shanti", "शांत", "sukoon"],
    "tired": ["tired", "exhausted", "sleepy", "થાક", "thak", "थक", "थका",
              "neend", "ઊંઘ"],
    "stressed": ["stressed", "anxious", "worried", "overwhelmed", "tension",
                 "ચિંતા", "chinta", "चिंता", "परेशान", "pareshan"],
    "sad": ["sad", "lonely", "cried", "દુઃખ", "dukh", "दुख", "उदास", "udaas"],
}

_THEME_KEYWORDS = {
    "work": ["work", "working", "worked", "office", "meeting", "deadline", "job",
             "કામ", "ઓફિસ", "kaam", "काम", "ऑफिस"],
    "family": ["family", "mom", "mother", "dad", "father", "home", "ઘર",
               "મમ્મી", "પપ્પા", "ghar", "घर", "मम्मी", "पापा"],
    "friends": ["friend", "friends", "મિત્ર", "dost", "दोस्त", "yaar"],
    "health": ["health", "gym", "run", "running", "walk", "walking", "walked",
               "yoga", "doctor", "કસરત", "सेहत", "व्यायाम"],
    "food": ["food", "lunch", "dinner", "breakfast", "chai", "coffee",
             "જમવાનું", "ચા", "khana", "खाना", "चाय"],
    "money": ["money", "salary", "bill", "bills", "budget", "પૈસા", "paisa", "पैसा"],
    "study": ["study", "studying", "studied", "exam", "exams", "learn", "course",
              "book", "books", "ભણ", "ભણવ", "ભણ્ય", "ભણત", "पढ़ाई", "padhai"],
    "travel": ["travel", "trip", "train", "bus", "flight", "મુસાફરી",
               "सफ़र", "safar"],
    "sleep": ["sleep", "slept", "sleeping", "ઊંઘ", "neend", "नींद"],
}

_PEOPLE_WORDS = [
    "mom", "mother", "dad", "father", "sister", "brother",
    "મમ્મી", "પપ્પા", "બા", "ભાઈ", "બહેન", "દાદા", "દાદી",
    "मम्मी", "पापा", "भाई", "बहन", "mummy", "papa", "baa", "bhai",
]

_WIN_WORDS = ["finished", "completed", "achieved", "won", "proud", "done",
               "પૂરું", "સફળ", "हो गया", "पूरा", "jeet"]
_INTENTION_WORDS = ["tomorrow", "કાલે", "kaale", "kale", "कल", "plan to",
                    "will try", "intend", "goal"]

_STOP_CAPS = {
    "I", "The", "A", "An", "Today", "Tomorrow", "Yesterday", "It",
    "My", "We", "He", "She", "They", "But", "And", "So", "This",
    "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday",
    "Sunday", "January", "February", "March", "April", "May", "June",
    "July", "August", "September", "October", "November", "December",
    "Morning", "Afternoon", "Evening", "Night", "Weekend", "Office",
    "Home", "Work", "Gym", "Dinner", "Lunch", "Breakfast", "Chai",
    "Coffee", "Aaj", "Sarvam", "English", "Hindi", "Gujarati", "Hinglish",
    "Mumbai", "Delhi", "Ahmedabad", "Surat", "Vadodara", "Rajkot",
    "Pune", "Bengaluru", "Bangalore", "Hyderabad", "Chennai", "Kolkata",
    "Jaipur", "India", "Paris", "London",
}


def heuristic_analysis(transcript: str) -> dict:
    text = transcript.strip()
    sentences = _sentences(text)

    scores = {label: 0 for label in MOOD_SCORES if label != "mixed"}
    for label, words in _MOOD_WORDS.items():
        for w in words:
            if _find_term(w, text, exact_ascii=True):
                scores[label] += 1
    best = max(scores, key=lambda k: scores[k])
    mood_label = best if scores[best] > 0 else "mixed"
    # Positive + negative signals together read as mixed.
    if scores.get("happy", 0) and (scores.get("sad", 0) or scores.get("stressed", 0)):
        mood_label = "mixed"

    people: list[dict] = []
    seen_people: set[str] = set()
    for match in re.finditer(r"\b[A-Z][a-z]{2,}(?:\s[A-Z][a-z]{2,})?\b", text):
        name = match.group(0)
        # Capitalised sentence-starters ("Chai with Baa...") are not people;
        # kinship words are still caught by _PEOPLE_WORDS below.
        before = text[:match.start()].rstrip(" \t\r\n\"'”’)")
        if not before or before[-1] in ".!?।\n":
            continue
        parts = name.split()
        if any(part in _STOP_CAPS for part in parts) or name.casefold() in seen_people:
            continue
        seen_people.add(name.casefold())
        people.append({"name": name, "quote": _sentence_with(text, name)})
    for word in _PEOPLE_WORDS:
        if word.casefold() not in seen_people:
            m = _find_term(word, text, exact_ascii=True)
            if m:
                seen_people.add(word.casefold())
                people.append({"name": m.group(0),
                               "quote": _sentence_with(text, m.group(0))})

    themes: list[dict] = []
    for theme, words in _THEME_KEYWORDS.items():
        for w in words:
            m = _find_term(w, text, exact_ascii=True)
            if m:
                themes.append({"name": theme,
                               "quote": _sentence_with(text, m.group(0))})
                break

    win = ""
    intention = ""
    for sent in sentences:
        if not win and any(_find_term(w, sent, exact_ascii=True) for w in _WIN_WORDS):
            win = sent[:300]
        if not intention and any(_find_term(w, sent, exact_ascii=True) for w in _INTENTION_WORDS):
            intention = sent[:300]

    title = (sentences[0] if sentences else text)[:60].strip()
    summary = text[:200].strip()
    return {
        "title": title or "Diary entry",
        "summary": summary,
        "mood_label": mood_label,
        "mood_score": MOOD_SCORES[mood_label],
        "people": validate_tagged(people, text),
        "themes": validate_tagged(themes, text),
        "win": win,
        "intention": intention,
    }


def _ground_span(raw_val, transcript: str, fallback: str) -> str:
    """Ensure win/intention exists in the original transcript; fall back to
    heuristic transcript extraction or empty string if invented."""
    if isinstance(raw_val, dict):
        raw_val = raw_val.get("quote") or raw_val.get("text") or ""
    cand = " ".join(str(raw_val or "").split()).strip()[:300]
    if not cand:
        return ""
    if len(cand) < 2 or not re.search(r"[\w\u0900-\u0963\u0966-\u0DFF]", cand):
        return fallback
    if cand in transcript:
        return cand
    norm_tx = " ".join(transcript.split())
    if cand in norm_tx:
        return cand
    norm_cf = norm_tx.casefold()
    cand_cf = cand.casefold()
    if len(norm_cf) == len(norm_tx) and len(cand_cf) == len(cand):
        idx = norm_cf.find(cand_cf)
        if idx >= 0:
            return norm_tx[idx:idx + len(cand)][:300]
    return fallback


def validate_analysis(raw, transcript: str) -> dict:
    """Validate a model/seed analysis dict; fall back per-field to the
    heuristic so a partial/garbled model reply still yields a full entry."""
    fallback = heuristic_analysis(transcript)
    if not isinstance(raw, dict):
        return fallback
    mood_label, mood_score = normalise_mood(raw.get("mood_label"),
                                            raw.get("mood_score"))
    people = validate_tagged(raw.get("people"), transcript)
    themes = validate_tagged(raw.get("themes"), transcript)
    return {
        "title": str(raw.get("title") or fallback["title"]).strip()[:80]
                 or fallback["title"],
        "summary": str(raw.get("summary") or fallback["summary"]).strip()[:400]
                   or fallback["summary"],
        "mood_label": mood_label,
        "mood_score": mood_score,
        # Model tags/wins/intentions not grounded in the transcript are dropped
        # or replaced by grounded heuristic spans.
        "people": people,
        "themes": themes,
        "win": _ground_span(raw.get("win"), transcript, fallback["win"]),
        "intention": _ground_span(raw.get("intention"), transcript,
                                  fallback["intention"]),
    }
