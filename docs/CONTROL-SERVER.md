# CLIP AI Control Server

## Scope in this milestone
This adds a same-origin Netlify function adapter for Supabase Auth and wallet RPCs, plus a database migration for user wallets, an append-only coin ledger, subscription metadata, idempotent spending, and service-role-only grants.

## Required setup before accounts work
1. Create a Supabase project.
2. Apply `supabase/migrations/202612060001_clip_ai_control_plane.sql`.
3. Set Netlify environment variables: `SUPABASE_URL`, `SUPABASE_ANON_KEY`, and `SUPABASE_SERVICE_ROLE_KEY`.
4. Deploy the Netlify site and function.

The function intentionally reports `configured: false` until these values exist. No service credentials are committed to this repository. The service-role key must remain server-side.

## Current API
- `GET /.netlify/functions/control-api/health`: configuration status only.
- `POST /.netlify/functions/control-api/auth/signup`: create a Supabase Auth user.
- `POST /.netlify/functions/control-api/auth/login`: password sign-in.
- `POST /.netlify/functions/control-api/auth/logout`: revoke the current session.
- `GET /.netlify/functions/control-api/me`: verify the bearer token and return the authenticated user's wallet snapshot.
- `POST /.netlify/functions/control-api/wallet/spend`: server-mediated fixed-price spending (100 yellow per 10-second clip; 2 blue per second for watermark removal).

## Security and money boundaries
- Client-supplied user IDs are never trusted; identity is resolved from the verified access token.
- Access tokens stay in JavaScript memory and are not persisted to localStorage.
- Coin grants are not exposed through the public API. The SQL grant function is executable only by Supabase service_role.
- Ledger idempotency keys prevent repeated transaction application.
- Yellow balances can become negative only through server-side grant/reversal operations; blue balances cannot become negative.
- The $7 subscription and daily 500 yellow / 200 blue benefit are represented in subscription metadata, not active billing. No checkout, payment capture, daily grant scheduler, or subscription activation endpoint is enabled in this milestone.
- Daily free yellow grants and 48-hour expiry processing are not active until a trusted scheduler is added.
- The wallet schema is not a substitute for a security review or production financial audit.

## Deployment status
The code and migration are committed separately from infrastructure setup. Supabase provisioning, migration application, Netlify secrets, and live authentication remain operator setup steps.
