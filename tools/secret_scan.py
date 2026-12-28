#!/usr/bin/env python3
"""Scan the repo for committed secrets.  Exit non-zero on any hit.

Usage:
    python3 tools/secret_scan.py [root]

``root`` defaults to the build root (the parent of tools/).  Every
text file under root is scanned, including dotfiles such as ``.env``
(but not ``.git/`` internals, virtualenvs, ``node_modules`` or
``__pycache__``).  Binary files and files over 1 MiB are skipped.

What counts as a hit
--------------------
* a Sarvam key assigned a real-looking value
* credential-reference tokens (the ``hsurr:`` prefix form)
* private-key blocks (PEM headers)
* well-known token shapes: OpenAI-style, AWS access key ids, GitHub
  tokens, Slack tokens, Google API keys
* a KEY / TOKEN / SECRET / PASSWORD variable assigned a long
  quoted literal

What does not count
-------------------
* ``.env.example`` (or any file) with an *empty* placeholder, or a
  placeholder value such as ``your-key-here``, ``<...>``, ``${...}``,
  ``changeme`` or ``xxx`` -- placeholders are how you document a
  variable without leaking it.
* Mentions of a variable *name* with no value (docs, ``os.environ``
  lookups, tests asserting the key is absent).

Hits are reported as ``path:line: pattern-name`` only.  The matched
value is never printed: a secret scanner that echoes secrets into CI
logs is part of the problem.
"""

from __future__ import annotations

import re
import sys
from pathlib import Path

MAX_FILE_BYTES = 1 << 20  # 1 MiB

SKIP_DIRS = {
    ".git", "__pycache__", "node_modules", ".venv", "venv",
    ".mypy_cache", ".pytest_cache", ".tox", "build",
}
BINARY_SUFFIXES = {
    ".png", ".jpg", ".jpeg", ".gif", ".webp", ".ico", ".pdf", ".zip",
    ".gz", ".tar", ".mp3", ".wav", ".ogg", ".mp4", ".webm", ".woff",
    ".woff2", ".ttf", ".otf", ".pyc", ".so", ".dll", ".exe", ".bin",
}

# Placeholder values that document a variable without leaking a secret.
_PLACEHOLDER = re.compile(
    r"^(?:|your[-_ ].*|.*[-_ ]here|example.*|placeholder.*|changeme.*|"
    r"x{3,12}|\.\.\.|<[^>]*>|\$\{[^}]*\}|dummy.*|fake.*|test[-_ ].*|"
    r"none|null|todo.*)$",
    re.IGNORECASE,
)

# (name, pattern, group holding the value to placeholder-check or None)
# Patterns are written so this file's own source does not match them:
# e.g. the assignment patterns require a long value character class
# right after '=', which the regex text itself does not contain.
PATTERNS: list[tuple[str, re.Pattern, int | None]] = [
    (
        "sarvam-api-key-assignment",
        re.compile(r"SARVAM_API_KEY\s*=\s*[\"']?([A-Za-z0-9_\-]{16,})"),
        1,
    ),
    (
        "credential-reference-token",
        re.compile(r"hsurr:[A-Za-z0-9_\-]{8,}"),
        None,
    ),
    (
        "private-key-block",
        re.compile(r"-{5}BEGIN (?:RSA |EC |DSA |OPENSSH |PGP )?PRIVATE KEY-{5}"),
        None,
    ),
    (
        "openai-style-key",
        re.compile(r"\bsk-(?:proj-)?[A-Za-z0-9_\-]{20,}"),
        None,
    ),
    (
        "aws-access-key-id",
        re.compile(r"\b(?:AKIA|ASIA)[0-9A-Z]{16}\b"),
        None,
    ),
    (
        "github-token",
        re.compile(r"\b(?:ghp|gho|ghu|ghs|ghr)_[A-Za-z0-9]{30,}\b"),
        None,
    ),
    (
        "github-fine-grained-token",
        re.compile(r"\bgithub_pat_[A-Za-z0-9_]{30,}\b"),
        None,
    ),
    (
        "slack-token",
        re.compile(r"\bxox[baprs]-[A-Za-z0-9\-]{10,}"),
        None,
    ),
    (
        "google-api-key",
        re.compile(r"\bAIza[0-9A-Za-z_\-]{30,}"),
        None,
    ),
    (
        "env-unquoted-secret",
        re.compile(r"(?m)^[A-Z0-9_]*(?:KEY|SECRET|TOKEN|PASSWORD)[A-Z0-9_]*=([^\s#]{16,})"),
        1,
    ),
    (
        "json-secret-literal",
        re.compile(r'"(?:api[_-]?key|secret|token|password|sarvam_api_key)"\s*:\s*"([^"\s]{16,})"'),
        1,
    ),
    (
        "sarvam-sk-underscore-key",
        re.compile(r"\bsk_[A-Za-z0-9_\-]{20,}\b"),
        None,
    ),
    (
        "generic-secret-assignment",
        re.compile(
            r"(?i)\b[A-Za-z0-9_]*(?:api[_-]?key|secret|token|password|passwd)"
            r"[A-Za-z0-9_]*\s*[:=]\s*[\"']([^\"'\s]{16,})[\"']"
        ),
        1,
    ),
]


def _is_placeholder(value: str) -> bool:
    return bool(_PLACEHOLDER.match(value.strip()))


def scan_file(path: Path) -> list[tuple[int, str]]:
    """Return [(line_number, pattern_name)] for one file."""
    try:
        if path.stat().st_size > MAX_FILE_BYTES:
            return []
        raw = path.read_bytes()
        if b"\x00" in raw:
            return []
        text = raw.decode("utf-8", errors="replace")
    except OSError:
        return []  # unreadable or binary: not a text secret carrier
    hits: list[tuple[int, str]] = []
    for lineno, line in enumerate(text.splitlines(), 1):
        for name, pattern, value_group in PATTERNS:
            for match in pattern.finditer(line):
                if value_group is not None and _is_placeholder(match.group(value_group)):
                    continue
                hits.append((lineno, name))
                break  # one hit per pattern per line is enough
    return hits


def iter_files(root: Path):
    import os
    for dirpath, dirs, files in os.walk(root):
        dirs[:] = sorted(d for d in dirs if d not in SKIP_DIRS)
        for name in sorted(files):
            path = Path(dirpath) / name
            if path.suffix.lower() not in BINARY_SUFFIXES:
                yield path


def main(argv: list[str] | None = None) -> int:
    argv = sys.argv[1:] if argv is None else argv
    if len(argv) > 1:
        print("usage: python3 tools/secret_scan.py [root]", file=sys.stderr)
        return 2
    root = Path(argv[0]).resolve() if argv else Path(__file__).resolve().parent.parent
    if not root.is_dir():
        print(f"error: root is not a directory: {root}", file=sys.stderr)
        return 2

    total_hits = 0
    files_scanned = 0
    for path in iter_files(root):
        files_scanned += 1
        for lineno, name in scan_file(path):
            total_hits += 1
            try:
                shown = path.relative_to(root)
            except ValueError:
                shown = path
            print(f"{shown}:{lineno}: {name}")

    if total_hits:
        print(
            f"\nsecret_scan: {total_hits} hit(s) in {files_scanned} file(s) "
            f"under {root}. Values are not printed; open the lines above, "
            "remove the secret, and rotate it -- deleting is not enough "
            "once it has been committed.",
            file=sys.stderr,
        )
        return 1
    print(f"secret_scan: clean ({files_scanned} file(s) scanned under {root})")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
