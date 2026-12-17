# CLIP AI API Gateway (private preview)

An isolated Cloudflare Worker prototype. It does not replace Firebase Functions yet.

## Included

- `GET /health` smoke-test route.
- Authenticated `POST /api/analyze`.
- Firebase ID-token RS256 signature verification using Google's published Secure Token certificates.
- Gemini-only provider integration for the first migration step.
- Provider key read from Cloudflare Worker Secret `GEMINI_API_KEY`; never sent to the browser.
- Input validation, a 700 KB body cap, and response normalization compatible with CLIP AI's current analysis shape.
- Optional KV binding `USAGE_KV` for a basic per-user daily request counter.

## Important limitations

- Firebase Admin's revocation/disabled-user check is not replicated. A revoked token may remain accepted until expiry (normally up to about one hour). Keep the existing Firebase Functions endpoint available until this gap is addressed.
- The daily quota is **not enforced** unless a KV namespace is bound as `USAGE_KV`. Bind it before any public test. KV read-modify-write is not an atomic distributed counter; this is only a basic abuse guard, not billing-grade enforcement.
- Configure `FIREBASE_PROJECT_ID` and `ALLOWED_ORIGINS` as Worker variables; configure `GEMINI_API_KEY` as a Cloudflare Secret. Never commit keys.
- Worker only routes API requests. It does not process or train on video files.
- Gemini billing is separate from Cloudflare's free request quota.
- Prompt parity with `functions/ai-core.js` is not yet proven. Compare both on a fixed test set before switching the frontend.
- The certificate verifier checks signature, issuer, audience, expiry, issued-at and auth-time claims.

## Local tests

Run `npm test` from this directory with Node.js 22 or later.

## Private preview setup

1. Install Wrangler locally.
2. Create a KV namespace and bind it as `USAGE_KV`.
3. Set `FIREBASE_PROJECT_ID` and `ALLOWED_ORIGINS` in the Cloudflare dashboard.
4. Add `GEMINI_API_KEY` with Wrangler's secret command.
5. Run tests and deploy a private preview.
6. Do not set `VITE_CLIPAI_AI_API_URL` until response compatibility, quota enforcement, and Android/Desktop tests pass.

This code has not been deployed or connected to the production frontend.
