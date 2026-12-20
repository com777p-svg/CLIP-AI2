# CLIP AI API Gateway (private preview)

An isolated Cloudflare Worker prototype. It does not replace Firebase Functions yet and analysis is disabled by default.

## Included

- `GET /health` smoke-test route.
- Authenticated `POST /api/analyze`.
- Firebase ID-token RS256 signature verification using Google's published Secure Token certificates.
- Gemini, OpenAI and Anthropic provider chain with configurable fallback order.
- Preserves CLIP AI local candidate moments, opt-in user-rated editorial examples, and anonymized collective guidance in the same analysis request.
- Provider key read from Cloudflare Worker Secret `GEMINI_API_KEY`; never sent to the browser.
- Input validation, a 700 KB body cap, and response normalization compatible with CLIP AI's current analysis shape.
- Exact-origin CORS allowlist.
- Optional KV binding `USAGE_KV` for a basic per-user daily request counter.

## Required configuration before a private analysis test

- `FIREBASE_PROJECT_ID`: Firebase project ID.
- `ALLOWED_ORIGINS`: comma-separated exact website origins; do not use wildcard origins.
- `ENABLE_ANALYZE=true`: explicit feature flag; leave false until secrets and KV are configured.
- At least one provider key as a Cloudflare Worker Secret: `GEMINI_API_KEY`, `OPENAI_API_KEY`, or `ANTHROPIC_API_KEY`.
- Optional `CLIPAI_AI_PROVIDER_ORDER`, e.g. `gemini,openai,anthropic`; only configured keys are used.
- Optional model variables: `GEMINI_MODEL`, `OPENAI_MODEL`, `ANTHROPIC_MODEL`.
- `USAGE_KV`: bind a KV namespace before enabling analysis.

## Important limitations

- Firebase Admin's revocation/disabled-user check is not replicated. A revoked token may remain accepted until expiry (normally up to about one hour). Keep the existing Firebase Functions endpoint available until this gap is addressed.
- The KV daily counter is not an atomic distributed transaction; it is a basic abuse guard, not billing-grade enforcement. Keep the gateway in private preview and set Cloudflare account-level rate limits before public release.
- Worker only routes API requests. It does not process or train on video files.
- Gemini billing is separate from Cloudflare's free request quota.
- Prompt inputs now retain local candidates, opt-in editorial examples and anonymized collective patterns. Exact output quality parity with `functions/ai-core.js` still needs a fixed-video comparison before switching the frontend.
- Provider fallback may incur charges at more than one provider if earlier providers fail; configure only the providers you intend to use.
- The certificate verifier checks signature, issuer, audience, expiry, issued-at and auth-time claims.

## Local tests

Run `npm test` from this directory with Node.js 22 or later. GitHub Actions runs this suite on changes to this folder.

## Private preview setup

1. Install Wrangler locally.
2. Create a KV namespace and bind it as `USAGE_KV`.
3. Set `FIREBASE_PROJECT_ID` and `ALLOWED_ORIGINS` in the Cloudflare dashboard.
4. Add `GEMINI_API_KEY` with Wrangler's secret command; never add it to Git.
5. Keep `ENABLE_ANALYZE=false` until the required configuration is complete.
6. Run tests and deploy a private preview; verify `/health`.
7. Enable analysis only after authentication, KV, origin, and response compatibility tests pass.
8. Do not set `VITE_CLIPAI_AI_API_URL` until Android/Desktop tests pass.

This code has not been deployed or connected to the production frontend.
