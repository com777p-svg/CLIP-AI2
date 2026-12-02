# CLIP AI Resource-Aware Distributed Processing

## Goal
Reduce peak RAM, avoid unnecessary server work, and keep the system responsive as usage grows. The architecture uses standard distributed-systems patterns (bounded queues, small workers, backpressure, caching, and optional edge processing); it is not tied to a particular country's implementation.

## Proposed flow
1. The API validates the job and stores its metadata.
2. A scheduler creates small, idempotent tasks: media inspection, proxy generation, audio transcription, scene sampling, candidate scoring, selected-range retrieval, rendering, and cleanup.
3. Tasks enter a durable queue. Workers claim one task at a time, acknowledge completion, and retry transient failures with a bounded retry count.
4. Each worker has a memory ceiling and concurrency limit. The scheduler reserves headroom for the operating system and other requests.
5. Long media is processed in short time chunks with a small overlap. Audio and video analysis are streamed or chunked rather than loading a full hour into RAM.
6. Results and intermediate artifacts are stored with content hashes and job versions. Repeated unchanged work can reuse cached results.
7. The final renderer receives only selected ranges and exports one clip at a time, then releases temporary memory.

## Execution placement
- Browser/device: optional lightweight preview, user-approved local processing, and tasks that fit the device's measured capability.
- Server workers: shared orchestration, authorized source adapters, tasks needing stable connectivity, and final jobs that the device cannot handle.
- Specialized workers: audio transcription, video transforms, and AI inference can use different worker pools and limits.

Device participation must be opt-in, visible per task, revocable, and limited to the user's own active job unless a separate explicit contribution program is designed. Never run hidden background tasks or consume device resources without consent.

## RAM and queue controls
- Start conservatively: 2 concurrent tasks per small worker; tune from measured peak RAM, not guesswork.
- Enforce per-task memory limits and a global queue/concurrency budget.
- Apply backpressure: when RAM or queue depth crosses a threshold, pause new work, reduce concurrency, or defer low-priority jobs.
- Prioritize interactive jobs, but use fair scheduling so one account cannot monopolize workers.
- Use bounded retries, timeouts, cancellation, and cleanup for temporary files.
- Record peak RSS, task duration, queue wait, bytes transferred, cache hits, and failures.

## Relationship to the 500 MB media budget
The media-byte budget and RAM budget are separate controls. A 500 MB download limit does not mean a 500 MB RAM allowance. Stream downloads to bounded storage, count actual bytes, and stop at the hard byte limit. Never buffer an entire 500 MB file in memory. The 144p analysis proxy and selected higher-quality ranges remain a separate two-stage media plan.

## Current implementation status
- `web/resource-budget.js` provides deterministic planning helpers for memory-aware placement and chunk boundaries.
- `web/resource-budget.test.js` covers those helpers.
- These are planning utilities only. There is not yet a durable queue, distributed worker fleet, real-time RAM telemetry, object storage, or remote execution protocol. Do not present this architecture as deployed until those components are implemented and tested.


## Product decision (accepted)
The target architecture is hybrid:
- Server workers handle orchestration, authorized imports, shared queueing, and jobs that need reliable compute.
- The user's device may handle eligible lightweight or local tasks only after clear opt-in; consent is visible and revocable.
- The scheduler selects the placement based on measured resource availability, task memory estimates, job priority, and connectivity.
- The 144p proxy / selected source-range workflow is retained to avoid spending high-quality media bandwidth on footage that will not be used.

## Non-negotiable safeguards
- No hidden background processing, mining, or unrelated work on user devices.
- No task starts on a user's device without per-task permission and a clear stop control.
- No silent paid API usage or provider switching.
- Apply per-job media-byte limits independently from RAM limits.
- Workers must use bounded queues, bounded concurrency, timeouts, cancellation, cleanup, and actual memory/byte telemetry.
- Device contribution is not assumed to be available; the job must remain functional through server/local-file paths where possible.
