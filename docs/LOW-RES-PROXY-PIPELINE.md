# Low-resolution proxy and selective high-quality export

## Product decision

CLIP AI should not spend its full media budget importing every source at export quality. Use a two-stage workflow:

1. **Analysis proxy:** create or obtain a lightweight 144p rendition (256×144 for 16:9 where supported). Use it for low-cost preview, rough scene boundaries and initial speech/moment discovery. Do not treat this proxy as the final visual source.
2. **Moment selection:** AI returns timestamped candidate ranges. The user or Auto Mode selects the moments after ranking and context checks.
3. **Selective source retrieval:** request only the selected time ranges from the authorized source adapter, with a small context pad before/after each cut. Prefer the original 720p rendition or the best available rendition. Merge overlapping ranges so the same source seconds are not fetched twice.
4. **Final editing:** cut, caption and assemble those high-quality ranges, preserving original audio. Export at 720p when the source supports it.
5. **Budget enforcement:** track actual bytes transferred and stored across proxy, selected ranges and generated outputs. The 500 MB ceiling must be a real per-job or per-user quota, not merely a per-file limit.

## Important quality rule

A 144p file enlarged to 720p is still 144p detail. Upscaling changes output dimensions; it does not recover missing source information. If no higher-quality source rendition is available, CLIP AI must label the output as upscaled/low-detail and must not imply it is native 720p.

## Source compatibility

The best implementation is server-side or through a permitted platform adapter that can:
- inspect available renditions without downloading the full high-quality source;
- create or obtain a small proxy;
- retrieve authorized byte/time ranges or re-fetch only selected segments at higher quality;
- report actual resolution, bytes transferred and any restrictions.

Not every platform supports arbitrary time-range retrieval or 144p proxy streams through its official APIs. A public page URL is not automatically a downloadable media source. Do not bypass DRM, private-account controls, login walls or platform restrictions. Where selective retrieval is unavailable, offer a user-authorized source export or local file workflow.

## Current code status

- `web/proxy-import-plan.js` builds a deterministic plan for 144p analysis and selected higher-quality time ranges, including context padding, merging overlapping ranges, estimated proxy/source bytes, a reserve, and score-prioritized selection within the estimated budget.
- `web/proxy-import-plan.test.js` tests planning, safety boundaries, and estimated budget selection.
- The planner's bitrate-based byte totals are estimates only. A future worker must count actual transferred/stored bytes and stop before exceeding the hard quota; this code does not yet enforce a real 500 MB cap.
- This is planning logic only. It does **not** yet create the proxy, retrieve platform media, transcode clips or enforce a cumulative 500 MB job quota.
- The existing direct URL importer still downloads a single direct video file up to 500 MB. It does not yet use this two-stage pipeline.
- The next implementation milestone is a real authorized source adapter plus a media worker that can report available renditions and perform proxy/segment processing. Until then, UI must not label a link as imported or claim that the 144p→720p workflow is active.
