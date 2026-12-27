# Call Aaj — Sarvam Voice Agents setup

Backend API groundwork for an optional check-in call: the agent asks about
your day and the transcript becomes a diary entry via webhook. Code is in
`server/app.py` (`/api/voice-agent/call`, `/api/voice-agent/webhook`);
a live call needs a dashboard agent — this is not claimed live until
verified with a real call.

## Dashboard steps (Het)
1. Sarvam dashboard → Voice Agents: create agent "Aaj nightly check-in".
   Instructions: greet, ask how the day went, one follow-up about people
   mentioned, ask one thing they're grateful for / tomorrow's intention,
   gently nudge calling family if they mention missing them, close warmly.
   Never invent diary content; only collect what the user says.
2. Deploy it, note org_id + workspace_id (dashboard URL / Settings).
3. Set env on the server (never in repo):
   - `AAJ_VOICE_AGENT_CALL_ENABLED=1` (disabled by default)
   - `AAJ_VOICE_AGENT_CALL_TOKEN` (long random private token; send it as
     `X-Aaj-Call-Token` when triggering a call)
   - `AAJ_VOICE_AGENT_ORG_ID`, `AAJ_VOICE_AGENT_WORKSPACE_ID`
   - `AAJ_VOICE_AGENT_SECRET` (long random; webhook auth and phone hash key)
   - `AAJ_VOICE_AGENT_ALLOWED_PHONES` (comma-separated E.164 numbers
     verified out-of-band by the operator; all other targets are rejected)
   - `AAJ_VOICE_AGENT_CALL_TEMPLATE_JSON`: the request body for your agent
     (app_config/user_config/webhook_config per
     docs.sarvam.ai/api-reference/instant-outbound/create), with
     `{phone}` and `{device_id}` placeholders. webhook_config.url must be
     `https://<your-host>/api/voice-agent/webhook`, metadata must carry
     `{"device_id": "{device_id}"}`, and the webhook must send header
     `x-aaj-webhook-secret: <AAJ_VOICE_AGENT_SECRET>` if your setup
     supports custom headers; otherwise put the secret check behind your
     reverse proxy. Do not deploy the webhook without the secret check.
4. Test: POST /api/voice-agent/call {phone E.164, consent:true} with your
   device header; answer, speak, check the entry appears. The source is
   `voice_agent` when original text is supplied, or
   `voice_agent_translation` when only Sarvam's English translation is present, or
   `voice_agent_mixed` when the transcript combines original and translated turns.
   Redelivered webhooks dedupe by attempt_id (or interaction_id). Connected
   webhooks without a valid identifier are rejected rather than saved twice.

The API requires the private call token and only dials numbers in the
operator-verified allowlist. The server enforces one call per phone per 24
hours, a 15-minute per-device cooldown,
and at most three calls per device per 24 hours. Confirmed provider rejections
release the reservation. Network/provider outcomes that cannot be confirmed
remain reserved to prevent an accidental duplicate call; reconcile these with
the provider before retrying. Call-reservation records older than 30 days are
pruned when a new call is attempted. Webhook payloads are capped
at 256 KiB. The webhook captures the device's delete-generation before
transcript processing, so an in-flight webhook cannot restore an entry after
Delete All.

This is backend API groundwork only. The web app does not currently expose
a Call Aaj button. Do not describe it as an in-app feature until that UI exists.

Cost: Voice Agents from ~₹3/min + telephony. Calls count 20 quota units.
