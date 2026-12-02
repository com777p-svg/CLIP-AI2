# CLIP AI Engine — AI editing pipeline

## Approved product rules
- Auto Mode and Pro Mode share one project/media engine.
- Analyze a source video once and reuse its transcript, timestamps, scene metadata and candidate moments.
- A long source (including a 60-minute video) can yield multiple independent short clips.
- Select moments using measured editorial signals: hook strength, story clarity, curiosity, emotional impact, standalone context, audio clarity and visual quality. Penalize duplicate moments and missing context.
- Produce two subtitle versions from the same analysis: source-language captions preserving the words as spoken, and translated captions in the other language (Arabic ↔ English).
- Both outputs use the same selected video ranges and preserve the original audio.
- Current default: preserve the original audio and provide written captions/translation only. Dubbing, voice synthesis or voice replacement are not part of the current workflow. A future optional dubbing feature may be considered only as a separate user-controlled feature; it must never activate automatically.
- Scores estimate editorial potential only. Never promise virality, reach or views.

## Processing architecture
1. Netlify hosts the web UI and lightweight request validation only.
2. An import service stores source media temporarily in private object storage.
3. A queue creates a durable job; the browser does not need to remain open.
4. A GPU/CPU worker performs one media analysis pass and returns language detection, timestamped original transcript, scene boundaries, candidate ranges and measured editorial metrics.
5. Translation runs on extracted transcript text only, not on the video/audio again.
6. The shared engine builds one project manifest with two subtitle tracks/outputs and unchanged source audio.
7. Auto Mode assembles selected clips; Pro Mode receives the same ranges and transcript for manual refinement.
8. Publishing remains separate and requires user configuration.

## Free-tier and cost guardrails
- Start with free-tier resources only. Do not silently upgrade, attach paid GPUs, or create billable resources.
- Enforce provider quotas, job duration, maximum file size and concurrency.
- When free quota is exhausted, queue or pause jobs and explain the limit. Never auto-charge.
- Keep source media in private temporary storage with expiry and deletion controls.
- Keep provider tokens out of browser code and Git; use deployment environment variables.
- A free tier cannot be assumed to handle unlimited one-hour videos or concurrent users. Measure throughput before promising service levels.

## Current implementation boundary
web/ai-pipeline.js contains deterministic utilities for normalizing one transcript, ranking worker-scored candidates, and creating the bilingual manifest. It is not a translation model, downloader or GPU worker. A local Whisper transcription prototype now extracts five-minute audio chunks in the browser and runs an on-demand multilingual model; it has not yet been validated across mobile devices and is limited to files up to 250 MB and one hour. A real worker plus storage and queue are still required before end-to-end AI processing can be enabled.


## Local-first device processing (new foundation)
- The browser checks WebGPU, WebAssembly, Web Workers, WebCodecs, hardware concurrency and approximate device memory.
- Device classification is advisory only; it does not claim a model is loaded or that the phone can run a particular model.
- A lightweight scene pre-scan samples downscaled video frames locally and uses a Web Worker to flag large visual changes. It does not upload the media.
- Visual transitions are only technical scene-boundary hints. They are not semantic understanding and must never be treated as proof that a moment is funny, exciting, coherent or likely to perform.
- Next local stages can reuse these boundaries to avoid redundant decoding, then run speech recognition and semantic ranking with a suitable on-device model when device resources permit.
- On weaker devices, local preprocessing should remain optional and a queued free-tier worker can be used when available. No automatic paid fallback.
- Mobile browsers may throttle or suspend long-running tabs, so long jobs need checkpoints, progress reporting and resumable chunks.


## Transcript-based suggestion prototype (added)
- After the user explicitly runs local transcription, the UI now presents up to eight preliminary moment suggestions with timestamps.
- This prototype uses simple text cues, sentence punctuation, transcript length and segment duration. Its score is a heuristic, not an AI semantic rating, video understanding, or a prediction of reach.
- Suggestions avoid nearby overlapping ranges and can be reviewed by the user. They do not automatically cut or export video.
- Automated tests cover timestamp validation, cue suggestions and overlap filtering. The next real AI step remains integrating a semantic model that evaluates context, story completeness, emotion and audio/visual quality.


## URL import product requirement
- Users must be able to paste public HTTPS links from YouTube, TikTok, Instagram, Facebook, Twitch, Vimeo, X, Reddit, and other sources without the UI rejecting a valid link solely because its domain is not on a hard-coded allowlist.
- URL intake and media import are separate stages. Intake validates URL syntax and rejects local/private network targets; it must not imply that a video was downloaded.
- The importer should select a supported route per source: official platform API/OAuth where available, an authorized provider integration, an embeddable preview where appropriate, or a direct public media URL supplied by the user and permitted by its host.
- If a source requires login, owner authorization, or a platform-specific permission, explain that requirement and offer the supported authorization route. Do not attempt to bypass DRM, private-account restrictions, login walls, or platform access controls.
- Keep local file import as a fallback, not the only supported input method. Show clear per-source status: link accepted, authorization needed, import in progress, imported, or unsupported with an actionable reason.
- Do not silently turn a pasted page URL into an imported video. The user must see whether the actual media has become available in the editor.


## Low-resolution proxy and selective export (planning foundation)
- CLIP AI is designed to analyze a lightweight 144p proxy, retain candidate timestamps, and retrieve only selected source ranges at 720p or the best authorized rendition available.
- Upscaling a 144p proxy does not restore lost detail; it must not be presented as native 720p.
- The current `web/proxy-import-plan.js` only builds a deterministic plan and merges overlapping candidate ranges. It does not download proxies, retrieve source segments, transcode media or enforce a cumulative 500 MB quota.
- A real source adapter and media worker are still required. See [LOW-RES-PROXY-PIPELINE.md](./LOW-RES-PROXY-PIPELINE.md).
