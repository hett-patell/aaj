"""Verbatim proof integrity on public bundled data, not a live model benchmark."""
import json
from collections import Counter
from pathlib import Path

from server.heuristic import validate_analysis


def test_shipped_sample_fields_are_exact_substrings():
    seed = Path(__file__).resolve().parents[1] / "server/seed_entries.json"
    entries = json.loads(seed.read_text())["entries"]
    assert len(entries) == 15 and len({e["language"] for e in entries}) == 11
    counts = Counter()
    for e in entries:
        text = e["transcript"]
        result = validate_analysis(e, text)
        for field in ("people", "themes"):
            assert len(result[field]) == len(e[field])
            for item in result[field]:
                assert item["quote"] and item["quote"] in text
                counts[field] += 1
        for field in ("win", "intention"):
            assert result[field] == e[field] and result[field] and result[field] in text
            counts[field] += 1
    assert counts == {"people": 16, "themes": 40, "win": 15, "intention": 15}
