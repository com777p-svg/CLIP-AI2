# CLIP AI — Creator Content Production Package

## Product decision

CLIP AI is intended to turn one authorized long-form source into a coordinated set of publish-ready content assets. It is not positioned as a simple automatic trimmer.

The manual professional multi-track editor is deliberately deferred. The automatic production workflow remains a core product capability and must not be removed merely to ship an early version sooner.

## Supported languages

Only two publication languages are in scope:
- Arabic (`ar`)
- English (`en`)

Every completed clip package should provide Arabic and English copy/subtitle outputs. Do not add a third language unless the product owner changes this decision.

The original source audio is preserved. Dubbing and voice replacement are out of scope for the current product direction.

## Intended package contents

For each selected moment, the production system should eventually provide:

1. **Editorial selection**
   - Several strong, non-duplicate moments from the source.
   - Start/end timestamps and the evidence used to support the selection.
   - A transparent editorial score for hook strength, story clarity, context completeness, emotional impact, audio clarity, and visual quality.
   - No promise or guarantee of views, reach, or virality.

2. **Automatic editing**
   - A purposeful opening and pacing.
   - Clean cuts and context-preserving trims.
   - Platform-appropriate framing and aspect ratio.
   - Readable Arabic or English subtitles, with review/edit controls.
   - Suitable visual treatment without changing the original spoken audio.

3. **Bilingual publishing assets**
   - Arabic title, description, hashtags, and multiple hook options.
   - English title, description, hashtags, and multiple hook options.
   - Subtitle files/tracks in Arabic and English.
   - Separate export variants where needed; reuse the same analysis and selected time ranges rather than analyzing the source twice.

4. **Creator guidance**
   - Suggested platform and aspect ratio for each output.
   - A short explanation for each recommendation.
   - A quality checklist and concrete improvement suggestions.
   - Suggestions are editorial guidance, not a prediction of platform performance.

5. **Production outputs**
   - A high-quality export of each selected clip.
   - A reviewable package manifest listing all outputs and their language.
   - A clear status for each asset: pending, ready for review, approved, or failed.

## Subscription value

The paid experience should feel like a production assistant, not merely a higher export limit. Its intended value comes from the coordinated workflow: selecting meaningful moments, editing them, preparing two language versions, creating publishing copy, recommending platform formats, and checking output quality.

Exact free/paid limits, prices, and quotas are not defined by this document. Do not introduce charges, paid API calls, or cloud commitments without explicit product-owner approval.

## Delivery sequence

### Stage 1 — reliable production foundation
- Validate source media and authorization.
- Generate a low-resolution analysis proxy when the source permits it.
- Analyze speech, scene signals, and candidate moments in bounded chunks.
- Keep timestamps so selected ranges can be retrieved from the best available authorized source quality.
- Enforce actual byte, RAM, time, and concurrency limits.

### Stage 2 — editorial intelligence
- Connect a real AI worker for contextual moment evaluation.
- Compare candidates for context, clarity, duplicates, and opening strength.
- Produce a transparent edit plan before rendering.
- Keep heuristic signals clearly labeled as heuristics.

### Stage 3 — bilingual creator package
- Produce Arabic and English subtitle/copy outputs.
- Generate multiple hook options, titles, descriptions, and hashtags.
- Recommend platform formats with reasons.
- Let the creator review and correct text before export.

### Stage 4 — dependable rendering and delivery
- Render selected clips and variants with bounded workers.
- Reuse shared analysis and intermediate results.
- Provide per-asset progress, retries, cancellation, and cleanup.
- Add publishing integrations only after permissions and platform rules are reviewed.

The manual professional multi-track editor is a separate later stage and must not block the automatic production workflow.

## Current implementation status (honest)

- `web/ai-pipeline.js` contains utilities for scoring worker-supplied metrics and building bilingual subtitle manifests. It does not itself perform semantic AI analysis or translation.
- `web/content-package.js` validates worker-produced Arabic/English assets. `web/brain-workflow.js` now adds a local heuristic review step and editable Arabic/English starter templates from transcript excerpts; these are not semantic AI analysis, automatic translation, or AI-written publishing copy.
- `web/content-package.test.js` checks language restrictions, original-audio policy, clip validation, and platform validation.
- The browser now includes a Creator Workspace with transcript-triggered moment suggestions and editable bilingual content-package drafts. These suggestions remain heuristic and do not understand full video context.
- A Supabase-backed control API adapter, auth UI, wallet schema, and ledger RPC migration have been added. They remain inactive until a Supabase project is provisioned, the migration is applied, and server-only Netlify environment variables are configured.
- The browser app still does not connect a real semantic AI worker, translation service, production queue, distributed worker fleet, or end-to-end automatic rendering workflow.

Do not advertise any of those planned services as operational until implemented and tested end to end.


## Free access, blue coins, and subscription policy

The intended free tier is limited to one exported video of at most 15 seconds, with automatic basic editing and a visible CLIP AI watermark. A real ad must be served by an approved ad provider before export; a placeholder, timer, or fake "watched" event must never count as an ad view.

Blue coins are an in-app reward balance. Merely opting in to possible device participation does not earn coins. Coins are awarded only after a user separately approves a specific task, the task actually runs within the disclosed resource/time limits, and a trusted service verifies successful completion. The current browser-only consent preference is not a task scheduler or proof of completed work.

The product intends to let users redeem coins to remove both the watermark and ad requirement. The redemption price is intentionally unset pending product-owner approval. Subscription status, coin balances, export quotas, ad completion, and reward grants must be enforced server-side before production; localStorage is only a prototype and can be edited by users.

Current status:
- Free-export policy helper limits a non-subscriber to one selected clip and 15 seconds.
- Browser export adds a CLIP AI watermark to that free export.
- Ad provider integration is not connected; the app explicitly discloses this and does not pretend an ad played.
- Device opt-in no longer grants coins by itself.
- Verified task execution, secure wallet, subscription billing, ad completion callbacks, and coin redemption are not implemented.
