# Deploy and maintain Aaj

See the [README](README.md) for local setup and environment flags. Deploy the FastAPI service with the **matching production React build in `frontend/dist`**, HTTPS, a persistent mounted SQLite volume and ffmpeg. The old static `web/` fallback exists for compatibility; it is not at full feature or safety parity with React. Do not use it for new deployments or treat it as an audited substitute for a missing production build.

## Storage and first installation

- Set `AAJ_DB_PATH` to the intended absolute SQLite path on an already-mounted, writable persistent volume; keep data and all secrets outside release directories.
- For a **genuinely new installation only**, use the same environment and service account to run `python -m server.provision`. Do not run provisioning at startup, on routine upgrades or when an existing diary appears empty. It refuses to overwrite a database or identity companion.
- Existing pre-identity Aaj databases migrate in place on startup. A random identity is stored in SQLite and in the companion `<db>.identity` file. Verify the intended database, keep its identity companion and set `AAJ_DB_EXPECTED_ID` to that identity in service configuration **outside the volume**.
- A missing, replaced or incompatible database fails storage checks; ordinary requests cannot create a replacement diary. Restore the expected volume and restart the service. For an operator-verified restoration with a lost companion, stop the service and deliberately run `python -m server.provision --adopt-existing`. It refuses a conflicting marker or pinned identity.

Before upgrading, record the running application and asset version, data binding and configuration. Create a protected SQLite backup using the **SQLite online backup API** or `.backup`, not a copy of the main database during active WAL writes. Verify it with `PRAGMA quick_check;`, retain its matching identity companion, and never publish backups, recovery codes, keys or environment files.

## Build and check a staged release

Use a fresh non-production checkout with Python 3.11+ (CI uses 3.12), Node 20+, npm and ffmpeg. Do not load production credentials.

```sh
python -m venv .venv
. .venv/bin/activate
python -m pip install -r server/requirements.txt pytest -r tests/browser/requirements.txt
(cd frontend && npm ci && npm run build)
# Use an installed Chromium executable for the browser acceptance tests.
export AAJ_BROWSER_BIN=/path/to/chromium
export AAJ_TEST_CHROMIUM="$AAJ_BROWSER_BIN"
python -m pytest tests/ -q
python tools/secret_scan.py
python tools/release_receipt.py --landing-weight
```

CI checks the complete lockfile-built distribution and manifest against the checked-in bundle. Record the candidate commit, `sw_version`, `index_sha256` and `bundle_sha256` from the release receipt. Deploy the matching server and entire `frontend/dist` together, using the same data binding and configuration. Do not copy a developer database, virtual environment, node_modules or .env.

Set `ORIGIN` to the staged HTTPS origin (without a trailing slash), then verify the live build (not only HTTP 200):

```sh
curl -fsS "$ORIGIN/" | sha256sum
curl -fsS "$ORIGIN/landing" | sha256sum
curl -fsS "$ORIGIN/sw.js" | grep '^const VERSION = '
curl -fsS "$ORIGIN/health" | python -c 'import json,sys; h=json.load(sys.stdin); print({k:h.get(k) for k in ("ok","database_readable","server_key_configured","byok_enabled","features")})'
```

Both HTML hashes and the worker version should match the candidate. Health is a read-only readiness check, not proof that storage accepts writes or a live model returned useful results. Use an isolated synthetic diary and a dedicated test key (if required) to verify:

- Typing and actual microphone recording over HTTPS, source-quote recall, and an unrelated no-match query.
- Sample cleanup/restoration and preservation of personal entries.
- A saved weekly letter across navigation, refresh and service restart with the same data.
- Recovery and offline queue sync for the same diary, plus a warmed offline PWA shell after a release change.

Perform live provider and physical-device acceptance on the actual staged deployment before claiming live capture or playback. Never exhaust production quota for a test, disable protections or clear another visitor's storage.

## Cloudflare Worker

The `aaj` Worker serves the built React app at [aaj.networkshard.com](https://aaj.networkshard.com/) and forwards `/api` and `/health` over HTTPS to the existing FastAPI service at `arm.kingfisher-typhon.ts.net`. Keep that service running with its persistent volume and ffmpeg. Provider secrets stay on the backend. The two sites share the database, but browsers keep device IDs and offline queues separately for each origin. Use the recovery code to open an existing diary on the new domain.

After verifying the backend and building the release as above, run these commands from the repository root with a Cloudflare account authorized for the Worker and custom domain.

```sh
npx wrangler@4.177.0 deploy --dry-run
npx wrangler@4.177.0 deploy
```

The Worker deployment updates the frontend and routing only. Record the Worker version for rollback. Check the public homepage, **Open Aaj**, the direct `/#/today` link, and `/health`. The browser selects the landing page for a bare visit because URL fragments never reach the Worker. Cloudflare can inject a browser check with a per-response nonce into HTML, so compare the deployed assets and service worker against the release and account for that script when comparing HTML.

## Rollback

Pause writes before switching versions. Keep the failed release's receipt and a non-sensitive symptom. Return the service to the preserved known-good application **and its complete compiled assets**, with the same persistent binding and intended identity. Verify the prior receipt, health and a synthetic write/read.

Do not erase or replace the production database to fix UI. Older application code may be incompatible with newer schema changes; test the rollback and migration plan on a protected backup first. If compatibility is uncertain, keep writes paused. Restoring an older backup may discard entries created since that backup.

## Optional voice agent (backend only)

Outbound Voice Agents are **disabled by default**. They are not an in-app calling feature. Configure them only after creating and deploying an agent in the Sarvam dashboard and obtaining its organization/workspace IDs.

- `AAJ_VOICE_AGENT_CALL_ENABLED=1`; private random `AAJ_VOICE_AGENT_CALL_TOKEN` supplied as `X-Aaj-Call-Token` when invoking `POST /api/voice-agent/call`.
- `AAJ_VOICE_AGENT_ORG_ID`, `AAJ_VOICE_AGENT_WORKSPACE_ID`, private random `AAJ_VOICE_AGENT_SECRET`, and `AAJ_VOICE_AGENT_ALLOWED_PHONES` (operator-verified, consenting E.164 numbers).
- `AAJ_VOICE_AGENT_CALL_TEMPLATE_JSON`: operator-configured provider request template with `{phone}` and `{device_id}` placeholders. Set the callback URL to `https://<your-host>/api/voice-agent/webhook` with the originating diary's device ID in metadata. Require the `x-aaj-webhook-secret` header to match the configured secret, directly or via the authenticated reverse proxy. Do not deploy without the secret check.
- Follow the provider's documented instant-outbound request schema. A call request requires explicit consent and the private operator call token; the allowlist, cooldowns, quota and duplicate-call protections still apply.

Verify calls and authenticated webhook delivery only with consented, allowlisted synthetic test data. Calls may incur provider and telephony charges. See `.env.example` for configuration.
