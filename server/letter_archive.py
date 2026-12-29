"""Durable, text-only weekly reflections. Temporary speech artifacts stay in letter_cache."""
import hashlib
import json
import re
from datetime import date, timedelta


def stable_signature(entries):
    """A same-length correction must not be mistaken for the original."""
    fields = ("id", "date", "created_at", "language", "title", "transcript", "people",
              "themes", "mood_label", "win", "intention")
    values = [[e[k] for k in fields] for e in entries]
    return hashlib.sha256(json.dumps(values, ensure_ascii=False, separators=(",", ":"),
                                     sort_keys=True).encode()).hexdigest()


def source_week(conn, device, start, end, row_to_entry):
    return [row_to_entry(r) for r in conn.execute(
        "SELECT * FROM entries WHERE device_id=? AND is_sample=0 AND date BETWEEN ? AND ? "
        "ORDER BY date,created_at,id DESC", (device, start, end))]


def initialize(conn, devices, supported, row_to_entry):
    conn.execute("""CREATE TABLE IF NOT EXISTS weekly_letters (
      device_id TEXT NOT NULL, week_start TEXT NOT NULL, week_end TEXT NOT NULL,
      lang TEXT NOT NULL, letter TEXT NOT NULL, entry_count INTEGER NOT NULL,
      degraded INTEGER NOT NULL, source_sig TEXT NOT NULL, saved_at TEXT NOT NULL,
      PRIMARY KEY(device_id,week_start,lang))""")
    # Idempotent on upgrade, including databases opened by multiple workers.
    marker = ("__caps__", "weekly_letters_migration_v1")
    if conn.execute("SELECT 1 FROM meta WHERE device_id=? AND key=?", marker).fetchone():
        return
    for row in conn.execute("SELECT cache_key,payload,created_at FROM letter_cache ORDER BY created_at DESC"):
        # Never guess ownership from a prefix: a recovery code can contain ':'.
        parts = row["cache_key"].rsplit(":", 6)
        if len(parts) != 7:
            continue
        device, start, n, lang, voice, tag, signature = parts
        if not devices.fullmatch(device) or lang not in supported or tag not in ("off", "live"):
            continue
        try:
            monday = date.fromisoformat(start)
            end = (monday + timedelta(days=6)).isoformat()
            body = json.loads(row["payload"])
            if (not isinstance(body, dict) or monday.weekday() != 0 or body.get("sample_only") is not False
                    or body.get("not_enough") is not False or body.get("lang") != lang
                    or body.get("week_start") != start or body.get("week_end") != end
                    or body.get("voice") != voice or not isinstance(body.get("letter"), str)
                    or not body["letter"].strip() or not re.fullmatch(r"[0-9a-f]{16}", signature)):
                continue
            entries = source_week(conn, device, start, end, row_to_entry)
            old = hashlib.sha256("|".join(f"{e['id']}:{e['created_at']}:{len(e['transcript'])}"
                                         for e in entries).encode()).hexdigest()[:16]
            if not entries or str(len(entries)) != n or len(entries) != body.get("entry_count") or old != signature:
                continue
            conn.execute("INSERT OR IGNORE INTO weekly_letters VALUES(?,?,?,?,?,?,?,?,?)",
                         (device, start, end, lang, body["letter"], len(entries), int(bool(body.get("degraded"))),
                          stable_signature(entries), row["created_at"]))
        except (ValueError, TypeError, OverflowError):
            continue
    conn.execute("INSERT OR IGNORE INTO meta(device_id,key,value) VALUES(?,?,'1')", marker)


def forget_week(conn, device, entry_date):
    day = date.fromisoformat(entry_date)
    start = (day - timedelta(days=day.weekday())).isoformat()
    conn.execute("DELETE FROM weekly_letters WHERE device_id=? AND week_start=?", (device, start))


def record(conn, device, body, sig, now):
    """First successful writer of the same input wins; a template can upgrade to AI."""
    conn.execute("""
      INSERT INTO weekly_letters VALUES(?,?,?,?,?,?,?,?,?)
      ON CONFLICT(device_id,week_start,lang) DO UPDATE SET
        letter=excluded.letter, entry_count=excluded.entry_count, degraded=excluded.degraded,
        source_sig=excluded.source_sig, saved_at=excluded.saved_at
      WHERE weekly_letters.source_sig != excluded.source_sig
         OR (weekly_letters.degraded=1 AND excluded.degraded=0)
    """, (device, body["week_start"], body["week_end"], body["lang"], body["letter"],
          body["entry_count"], int(body["degraded"]), sig, now))
    return get(conn, device, body["week_start"], body["lang"])


def get(conn, device, start, lang):
    return conn.execute("SELECT * FROM weekly_letters WHERE device_id=? AND week_start=? AND lang=?",
                        (device, start, lang)).fetchone()


def public(row):
    item = {k: row[k] for k in ("week_start", "week_end", "lang", "letter", "entry_count", "saved_at")}
    return {**item, "degraded": bool(row["degraded"]), "saved": True, "sample_only": False}


def export(conn, device):
    return [public(row) for row in conn.execute(
        "SELECT * FROM weekly_letters WHERE device_id=? ORDER BY week_start DESC,lang", (device,))]
