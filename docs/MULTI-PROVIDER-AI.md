# Multi-provider AI gateway

The Netlify function `ai-provider-api.mjs` is a server-side gateway for Gemini, OpenAI, and Anthropic. It accepts timestamped transcript segments and sparse scene-change markers; it does not upload video or audio.

## Environment variables (Netlify only)
- `SUPABASE_URL`, `SUPABASE_ANON_KEY`: validate the signed-in CLIP AI user.
- One or more of `GEMINI_API_KEY`, `OPENAI_API_KEY`, `ANTHROPIC_API_KEY`.
- Optional model overrides: `GEMINI_MODEL`, `OPENAI_MODEL`, `ANTHROPIC_MODEL`.
- Optional order: `CLIPAI_AI_PROVIDER_ORDER=gemini,openai,anthropic`.

Provider fallback is limited to providers explicitly configured in the order. It does not silently select an unconfigured provider. API keys remain server-side. The browser client sends only transcript data and the user's access token.

## Current limits
- The gateway is an integration foundation; it is not wired into the Creator Brain UI yet.
- It performs transcript-based semantic analysis with optional scene timestamps, not visual understanding of the video frames.
- It does not process or store source media.
- There is no provider budget ledger/rate limiter yet; keep the function disabled until account authentication and operational limits are configured.
- Existing account UI still targets the legacy Supabase control API. Firebase Auth/Firestore migration remains a separate, not-yet-completed task.
