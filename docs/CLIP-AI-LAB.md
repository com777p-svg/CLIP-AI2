# CLIP AI Lab (مختبر CLIP AI)

The Lab is a dedicated, isolated workspace for experimenting with CLIP AI's AI Brain and editing pipeline before features are promoted to the main user workflow.

## Goals
- Test AI-provider integrations (OpenAI and other providers such as Anthropic) behind a provider-neutral interface.
- Compare model outputs on the same candidate moments and evaluate usefulness, context completeness, duplicate detection, and editing decisions.
- Inspect the evidence behind decisions: transcript excerpts, timestamps, scene-change signals, and model reasoning summaries (not hidden chain-of-thought).
- Test edit plans and exports on sample clips without affecting users' projects.
- Keep experiments separate from production defaults; promote only after tests and quality checks pass.
- Track latency, token/API usage, errors, and estimated costs. Never silently switch to a paid provider or exceed configured budget.
- Test local/free processing paths and report device limitations clearly.

## Current AI Brain baseline (implemented prototype)
- Local transcription supplies timestamped speech segments.
- Local scene scanning supplies sparse visual-change timestamps.
- `web/multimodal-moment-engine.js` fuses transcript cue scores with nearby scene-change evidence and exposes the signals behind each ranked candidate.
- The fusion engine is deterministic and heuristic. It does not recognize actions, jokes, emotion, game events, story meaning, or clip quality semantically.
- Unit tests cover transcript-only ranking, multi-signal support, and invalid input.

## Planned Lab areas
1. **AI Brain sandbox** — configurable provider/model, prompts and structured output schemas; API credentials stored server-side only.
2. **Moment evaluation bench** — compare candidate clips, scores, evidence, and overlap/context warnings.
3. **Editing-plan preview** — inspect proposed cuts, sequence, subtitles, framing, and effects before rendering.
4. **Test cases & regression suite** — saved anonymized/sample scenarios, expected outcomes, and checks to detect regressions.
5. **Provider & cost monitor** — usage, latency, failures, quotas, and hard budget controls.
6. **Experiment history** — versioned configurations and results; no automatic production promotion.
7. **Talk to AI Brain (Lab Chat)** — a conversation panel where the owner can ask the project's AI about errors, test results, confusing decisions, and proposed improvements. The chat should explain technical messages in clear Arabic or the user's selected language, show relevant error details and safe diagnostic logs, and let the owner add context or corrections.
8. **Guided troubleshooting** — the AI can identify likely causes, suggest a fix, explain why, and prepare a patch or test plan. It must show the proposed changes for review and require explicit approval before changing project files, settings, deployments, or production behavior.

## Safety, privacy, and boundaries
- Use only video/audio the tester is authorized to process.
- Do not bypass platform access controls, DRM, login restrictions, or download restrictions.
- Keep experiments opt-in; show what media and metadata are sent to external providers before cloud processing.
- Do not store user media or API keys in public logs or client-side code.
- Test environment must be isolated from publishing accounts and production projects.
- Any device-participation experiment requires explicit consent, task-level consent, and a stop/withdraw control.

## Promotion gate
An experiment can be promoted only after unit tests, integration checks, sample-quality review, privacy review, and cost-limit checks pass. The Lab should never label heuristic output as semantic AI understanding.


## Talk to AI Brain — owner-assisted troubleshooting

The Lab must include a persistent **Talk to AI Brain** conversation area. This is not a generic chatbot: it is connected to the Lab's authorized diagnostic context so the owner can understand and help solve project problems.

### Required behavior
- Explain build failures, runtime errors, failed tests, provider errors, and suspicious AI decisions in plain language; support Arabic and English.
- Show a readable error summary, affected feature, timestamp, test/build identifier, and relevant sanitized log excerpt. Provide a copyable diagnostic report.
- Let the owner reply with observations, corrections, screenshots or additional context, and let the AI ask one focused clarification when needed.
- Distinguish confirmed facts from hypotheses; show confidence/uncertainty and a way to verify the proposed cause.
- Offer step-by-step fixes, the expected impact, and tests that should pass afterward.
- When code changes are supported, prepare a reviewable patch/diff and run or request relevant tests. Never silently edit files, merge changes, deploy, spend API credits, or change production settings. Require the owner's explicit approval for each consequential action.
- Keep chat history tied to the relevant experiment/build, with controls to clear or export it. Do not expose API keys, access tokens, private media, or personal data in chat or logs.
- If the AI cannot access the relevant logs or project state, it must say so and ask the owner to provide the missing diagnostic information rather than inventing a cause.

### Example workflow
1. A build or test fails and the Lab records a sanitized diagnostic report.
2. The owner opens **Talk to AI Brain** and sees what failed and where.
3. The owner asks for an explanation or adds what they observed.
4. The AI proposes a cause, a fix, and a verification test.
5. The owner reviews and approves the patch; the system runs checks and reports the actual result.

The owner remains the decision-maker. The AI is a troubleshooting partner, not an unchecked administrator.
