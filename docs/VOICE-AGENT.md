# Call Aaj — Sarvam Voice Agents setup

A nightly check-in call: the agent asks about your day in your language,
and the transcript becomes a diary entry via webhook. Code is in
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
   - `AAJ_VOICE_AGENT_ORG_ID`, `AAJ_VOICE_AGENT_WORKSPACE_ID`
   - `AAJ_VOICE_AGENT_SECRET` (long random; webhook auth)
   - `AAJ_VOICE_AGENT_CALL_TEMPLATE_JSON`: the instant-outbound request
     body for your agent (app_config/user_config/webhook_config per
     docs.sarvam.ai/api-reference/instant-outbound/create), with
     `{phone}` and `{device_id}` placeholders. webhook_config.url must be
     `https://<your-host>/api/voice-agent/webhook`, metadata must carry
     `{"device_id": "{device_id}"}`, and the webhook must send header
     `x-aaj-webhook-secret: <AAJ_VOICE_AGENT_SECRET>` if your setup
     supports custom headers; otherwise put the secret check behind your
     reverse proxy. Do not deploy the webhook without the secret check.
4. Test: POST /api/voice-agent/call {phone E.164, consent:true} with your
   device header; answer, speak, check the entry appears (source
   `voice_agent`). Redelivered webhooks dedupe by attempt_id.

Cost: Voice Agents from ~₹3/min + telephony. Calls count 20 quota units.
