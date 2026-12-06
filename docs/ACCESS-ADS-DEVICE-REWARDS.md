# CLIP AI Access, Ads, and Device Rewards Backend Contract

Status: implementation contract only. No ad network, subscription provider, distributed worker queue, or trusted coin ledger is connected by this document.

## Product rules

- Free tier: one exported video per account/project entitlement, maximum 15 seconds, automatic edit, CLIP AI watermark, and one completed eligible ad view before export.
- Subscriber tier: monthly subscribers receive unlimited yellow creation coins while the subscription is active, plus 200 blue coins per day.
- Yellow coins: creation currency only. Each creation operation produces one automatically edited clip, maximum 15 seconds, with an animated CLIP AI watermark. Yellow coins are never used to remove watermarks. The monthly subscriber's yellow creation allowance is unlimited while the subscription is active. The number of yellow coins charged per non-subscriber creation and the free-user yellow earning/allocation rule remain unset; do not assume one yellow coin per creation.
- Blue coins: watermark-removal currency only. Redemption applies to one video at a time for users spending earned blue coins. Approved price: 20 blue coins per 10 seconds (2 blue coins per second); calculate proportionally and round any fractional coin total up to the next whole coin. Therefore, a 15-second clip costs 30 blue coins. Blue coins do not create videos.
- Blue-coin earning difficulty: keep blue coins meaningfully scarce for free users. They are earned only through optional, clearly described, genuinely completed and server-verified eligible tasks; do not grant coins merely for opting in or opening the app. Reward amounts and task frequency must be calibrated conservatively and published before a task is accepted. Never make device contribution mandatory, conceal resource use, or make rewards depend on unsafe or excessive device use.
- Monthly subscriber blue-coin allowance: credit 200 blue coins per subscription day to the server-side wallet. Unused daily credits accumulate without expiry while the account retains its earned balance; they are not reset or forfeited at the end of each day. Subscription expiry stops future daily grants but does not erase already credited blue coins.
- Subscriber benefits and coin balances must be represented separately: unlimited yellow creation entitlement while active, and a cumulative blue-coin ledger. Do not treat either as a client-side flag or local-storage balance.
- Device contribution: optional, off by default, and never required to use the editor. Opting in only permits the app to offer a specific task. Every task needs a separate confirmation showing purpose, estimated duration, data transferred, battery/network impact, and reward.
- No coins for opting in, opening the app, or merely accepting a task. Credit only after a trusted server verifies a completed task.
- Coins are in-app points, not cash, not transferable, and not withdrawable unless a separately reviewed product/legal decision changes that policy.


## Pricing decisions still required

The coin policy code is a pure rules module and is not a wallet or payment backend. The blue-coin watermark price is now configured at 2 coins per second, with fractional totals rounded up. The non-subscriber yellow-coin cost per creation and the free-user yellow earning/allocation rule remain unset.

The owner must still decide: (1) yellow-coin cost for one creation, (2) how free users earn or receive yellow coins, and (3) whether a monthly subscription removes the watermark directly or still uses its accumulated blue balance. Existing decisions remain: monthly subscribers have unlimited yellow creation and receive 200 cumulative blue coins per eligible subscription day.

## Trust boundaries

The browser is untrusted. Never accept a client-supplied subscriber flag, ad-completed flag, task-completed flag, coin balance, reward amount, or redemption result as authority.

The server must own account identity and subscription entitlements; ad-network server-side verification callbacks; the coin ledger and idempotency keys; task assignment, leases, validation, and reward settlement; and export authorization tokens.

The browser may display cached balances, but must not mint coins or unlock paid exports locally. Local storage is not a wallet.

## Proposed API

All endpoints require HTTPS. Account endpoints require an authenticated session and CSRF protection where cookie sessions are used.

### GET /api/v1/access

Returns the current server-authoritative entitlement, including tier, free exports remaining, 15-second cap, watermark/ad requirements, separate yellow and blue balances, yellow creation entitlement (including unlimited while an active monthly subscription applies), blue-coin daily grant (200 for an active monthly subscription), cumulative blue balance, and the approved duration-based watermark redemption cost. Missing, expired, or unverifiable responses must be treated as locked, not premium.

The server must credit the 200 daily blue coins idempotently for each eligible subscription day, including days when the user does not open the app. Credits accumulate; do not expire or reset unused balances at midnight. On subscription expiry, stop future daily credits but preserve the user's existing blue balance.

### POST /api/v1/ads/session

Creates a short-lived ad session for a specific export intent. Response includes an opaque session ID, provider configuration, expiry, and a server-generated nonce. The client does not decide that the ad was completed.

### POST /api/v1/ads/verify

Server-to-server only: accept the ad provider's signed callback / server-side verification payload. Validate signature, app placement, session nonce, account binding, expiry, and replay protection. A browser callback alone is never proof of a completed view.

### POST /api/v1/exports/authorize

Request includes selected clip metadata and either an ad session ID, a subscriber entitlement, or a coin redemption request. Server checks the one-video/15-second free rule, remaining quota, ad verification, and wallet balance. It returns a short-lived, single-use export authorization describing watermark and ad requirements. Do not send private source video to this endpoint.

### POST /api/v1/device/tasks/offer

Returns a task offer only if the user previously opted in and the device passes capability checks. Offer includes task ID and expiry; exact purpose and input/output byte estimates; maximum CPU/GPU time, memory, battery/network limits; whether any media leaves the device (default: no raw personal media); reward amount and validation criteria; and a task-specific consent nonce.

No task starts from this response alone.

### POST /api/v1/device/tasks/{taskId}/accept

Requires a fresh explicit user action and the task-specific consent nonce. A task lease is short-lived and revocable. The client must stop on cancel, tab close, loss of power/network constraints, or lease expiry.

### POST /api/v1/device/tasks/{taskId}/complete

Submits task output and evidence. The server independently validates output, task version, lease, limits, and duplicate submissions. Completion is not equivalent to reward approval.

### GET /api/v1/wallet

Returns the server ledger balance and recent entries. Each ledger entry has a unique transaction ID and immutable reason.

### POST /api/v1/wallet/redeem

Uses an idempotency key and server-configured redemption cost. The server atomically debits coins and issues a single-use export entitlement. Reject if the cost is unset, the balance is insufficient, or the request is replayed.

## Required abuse and privacy controls

- Use server-side idempotency for ad callbacks, task completion, coin credits, and redemption.
- Never expose provider secrets or signing keys in frontend bundles.
- Use signed, short-lived task leases and export tokens.
- Enforce rate limits, per-account/device quotas, anomaly detection, and audit logs.
- Do not reward raw device uptime or unverified client-reported work.
- Do not run hidden/background work, mine cryptocurrency, or process unrelated tasks.
- Show a persistent contribution indicator and a one-tap stop control while a task runs.
- Do not transfer original videos or personal data to another user's device. Use only explicitly licensed, minimized, non-sensitive task payloads unless a separate informed consent and security review approves otherwise.
- Keep consent revocable; refusal must not block ordinary local editing.
- Provide a clear privacy notice, retention period, deletion route, and contact route before enabling distributed processing.
- Complete a legal, platform-policy, security, and age-appropriate review before enabling ads, subscriptions, or device rewards for public users.

## Release gates

1. Choose an ad provider and implement server-side verification.
2. Implement authentication and subscription webhook verification.
3. Implement the server wallet and transactional redemption.
4. Implement a real task queue, worker validation, and reward settlement.
5. Add integration tests for replay, forged client events, expired tokens, duplicate tasks, and concurrent redemption.
6. Only then enable the related controls in the public UI.

Until these gates pass, the app must continue to disclose that these services are not connected. Do not simulate an ad view, subscription, distributed task, or coin award.
