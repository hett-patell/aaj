# Release Aaj without touching anyone's diary

Owner checklist. A new build is not proof the public judge URL is running it.
Use the existing HTTPS host and service manager; don't create a new public
database, expose a secret or restart unrelated services.

## 1. Before changing the service

- Record the **currently serving** commit/artifact, data binding and known-good
  release. Keep it available. Pin the candidate to the supplied commit or
  archive. A dirty production checkout is not a staging area.
- Keep data and secrets outside release directories. Aaj defaults to
  `server/aaj.db` next to the **imported server code**. Switching checkouts
  without an explicit binding can appear to start an empty diary. Preserve the
  existing absolute `AAJ_DB_PATH`, or under your migration plan bind to the same
  database and leave its directory intact, including on rollback.
- Make a consistent SQLite backup with the SQLite **online backup API** or
  `.backup` into a protected file. Copying the main DB alone while WAL writes
  are active is not a consistent backup. Verify the backup locally with
  `PRAGMA quick_check;` (expect `ok`) without reading user entries. Never
  publish the database, backup, keys, or environment file.

## 2. Stage and identify the exact candidate

Use a fresh non-production checkout with Python 3.11+ (CI uses 3.12), Node
20+, npm and ffmpeg. Use the lockfile and test-only database; don't inject
production secrets.

```sh
python -m venv .venv
. .venv/bin/activate
python -m pip install -r server/requirements.txt pytest
(cd frontend && npm ci && npm run build)
python -m pytest tests/ -q
python tools/secret_scan.py
python tools/release_receipt.py
```

Record the supplied source commit (or source archive hash), `sw_version`,
`index_sha256` and `bundle_sha256`. The receipt checks the compiled entry
and worker asset list against disk, including unversioned shell files. For
local route-size measurement run `python tools/release_receipt.py --landing-weight`
after the regular build (which includes the Vite manifest): boot +
deduplicated landing JS at gzip level 6, not a page-load timing, fonts or CSS.

CI compares a clean lockfile build, including its manifest, against all tracked
and newly generated files in `frontend/dist`. A green rebuilt bundle alone
is not proof the files shipped in the checkout match it.

Stage the **matching server code and complete frontend/dist together**. Don't
copy a virtual environment, node_modules, local database or .env. Don't edit
one chunk in the old live directory. Verify the staged bundle receipt before
switching. Change only Aaj using the host's normal release switch, with the
same persistent data binding, secrets and quota. Avoid switching mid-capture.

## 3. Verify the judge-facing build, not just HTTP 200

Set `ORIGIN` to the actual HTTPS judge origin, no trailing slash:

```sh
curl -fsS "$ORIGIN/" | sha256sum
curl -fsS "$ORIGIN/landing" | sha256sum
curl -fsS "$ORIGIN/sw.js" | grep '^const VERSION = '
curl -fsS "$ORIGIN/health" | python -c 'import json,sys; h=json.load(sys.stdin); print({k:h.get(k) for k in ("ok","database_readable","server_key_configured","byok_enabled","caps","features")})'
```

Both HTML hashes must equal `index_sha256`; the worker version must equal the
staged receipt. `/health` must return HTTP 200 and `database_readable: true`.
An unavailable database returns HTTP 503. This is a read-only readiness check,
not proof the volume accepts writes: save and reopen a synthetic note before
switching judge traffic. If a server key is intended, check the caps/kill switch permit
the demo. For BYOK, test only a dedicated demo key in Settings, not on camera.
A configured key flag or green health check does **not** prove a model returned
a valid result. Don't disable caps or enable optional high-cost features for a pitch.

## 4. Acceptance gates before recording or sending the link

| Gate | Pass condition |
|---|---|
| Cold first visit | New demo-only profile; light and dark. `/landing#sample-ask` → Rohan → exact original → બા → Cleopatra no-match. `/landing#sample-letter` shows two sample entries in English and Gujarati without a key, account or mic prompt. |
| Returning PWA | Refresh a warmed demo profile, then open the same app offline during a build change. Its last fully installed shell and chunks must load together; unrelated same-origin caches and the synthetic entries must survive. Never clear a real person's site data to force an update. |
| Sample cleanup | In a demo diary with examples and one personal synthetic note, use **Clear sample entries** on Today. Cancel: no change. Confirm: samples disappear; the personal note survives refresh. |
| Live recording on a phone | On actual HTTPS hardware allow mic, record a consented code-mixed sentence, save it, ask about a named detail, open its dated source and verify a verbatim passage. Try an unrelated question. Check the narrow layout with the keyboard open. |
| Weekly return | With two personal synthetic entries in the same diary week, generate the weekly letter. Navigate away and back, reload, and restart the staging process with the same database. Reopen the same letter, date range and language **without generating it again**. Test each translation, semantic or audible Bulbul claim you plan to show. Keep all local/sample/fallback labels visible. |
| Recovery | On a disposable profile deny the mic and verify typing. Check quota failure and offline recovery in staging/tests, not by exhausting production quota or changing the live kill switch. |

**Don't claim live success or record a live demonstration** if the public hash
is wrong, a quote isn't in the source, a saved demo note disappears or the
main voice path doesn't work on a real phone. A truthful typed/sample demo
is a useful backup, not verification of real Sarvam access.

## Roll back if a gate fails

1. Keep the failed receipt and a non-sensitive symptom. Do not log a diary,
   key or recovery code. Pause demo writes during the switch.
2. Point Aaj back to the preserved known-good application **and its compiled
   assets**, with the same production data and configuration. Restart only Aaj.
   Don't reset a shared checkout, drop tables, or restore an old DB to fix UI.
3. Verify previous public HTML and worker receipt, health and a synthetic note.
   If data compatibility is uncertain, pause writes and consult the backup/
   migration plan. A restore could discard entries created since that backup.

Current-build phone recording, provider quota and audible playback need
current operator evidence. Previous recordings aren't that receipt.
