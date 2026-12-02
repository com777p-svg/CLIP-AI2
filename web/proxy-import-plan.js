/**
 * Two-stage media plan: analyze a lightweight proxy, then request only selected
 * source ranges at export quality. This creates a plan; it does not download,
 * transcode, upscale or bypass source-platform permissions.
 */
export const DEFAULT_MEDIA_BUDGET_BYTES = 500 * 1024 * 1024;

export const MEDIA_RENDITIONS = Object.freeze({
  analysis: Object.freeze({ width: 256, height: 144, label: "144p" }),
  export: Object.freeze({ width: 1280, height: 720, label: "720p" })
});

function finiteNonNegative(value, name) {
  const number = Number(value);
  if (!Number.isFinite(number) || number < 0) {
    throw new TypeError(name + " must be a finite non-negative number.");
  }
  return number;
}

/**
 * Produces a selective source-fetch plan from reviewed candidate timestamps.
 * Ranges are padded for context and merged when they overlap.
 */
export function buildSelectiveRenditionPlan({
  durationSeconds,
  candidates,
  maxSourceBytes = DEFAULT_MEDIA_BUDGET_BYTES,
  contextPadSeconds = 2,
  maxClips = 12,
  sourceSupportsRangedRenditions = false
}) {
  const duration = finiteNonNegative(durationSeconds, "durationSeconds");
  const budget = finiteNonNegative(maxSourceBytes, "maxSourceBytes");
  const pad = finiteNonNegative(contextPadSeconds, "contextPadSeconds");
  if (!Array.isArray(candidates)) throw new TypeError("candidates must be an array.");
  const limit = Math.max(1, Math.min(50, Math.floor(Number(maxClips) || 12)));

  const valid = candidates.map((candidate, index) => {
    const start = finiteNonNegative(candidate?.start, "candidate start");
    const end = finiteNonNegative(candidate?.end, "candidate end");
    if (end <= start || start >= duration) return null;
    return {
      id: String(candidate.id ?? "candidate-" + (index + 1)),
      start: Math.max(0, start - pad),
      end: Math.min(duration, end + pad),
      score: Number.isFinite(Number(candidate.editorialScore)) ? Number(candidate.editorialScore) : null
    };
  }).filter(Boolean).sort((a, b) => (b.score ?? -1) - (a.score ?? -1)).slice(0, limit).sort((a, b) => a.start - b.start);

  const merged = [];
  for (const range of valid) {
    const previous = merged[merged.length - 1];
    if (previous && range.start <= previous.end) {
      previous.end = Math.max(previous.end, range.end);
      previous.candidateIds.push(range.id);
    } else {
      merged.push({ start: range.start, end: range.end, candidateIds: [range.id] });
    }
  }

  const selectedSeconds = merged.reduce((sum, range) => sum + range.end - range.start, 0);
  return {
    budgetBytes: budget,
    strategy: sourceSupportsRangedRenditions ? "proxy-then-selective-source-ranges" : "proxy-analysis-await-source-capability",
    analysisRendition: MEDIA_RENDITIONS.analysis,
    exportRendition: MEDIA_RENDITIONS.export,
    analysis: {
      purpose: "scene/transcript/moment discovery only",
      keepOriginalSource: false,
      note: "The 144p proxy is not suitable as the final visual source."
    },
    selectedSourceRanges: merged,
    selectedSourceSeconds: Math.round(selectedSeconds * 100) / 100,
    estimatedSavings: sourceSupportsRangedRenditions
      ? "Only selected time ranges need to be requested from the source; actual byte savings depend on source bitrate and adapter support."
      : "Not measurable yet: this source has no verified ranged-rendition adapter.",
    export: {
      requestedHeight: 720,
      sourceQualityRequired: "720p-or-better-when-available",
      upscalingAllowedOnlyAsFallback: true,
      note: "Upscaling a 144p proxy cannot restore lost detail."
    },
    withinBudget: budget > 0,
    executable: false,
    executionBlocker: sourceSupportsRangedRenditions
      ? "A real source adapter and media worker must execute the selected-range fetch and transcode."
      : "The source adapter must prove it can retrieve authorized time ranges or a higher-quality rendition."
  };
}
