/**
 * Two-stage media plan: analyze a lightweight proxy, then request only selected
 * source ranges at export quality. Planning only; adapters/workers execute it.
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

function mergeRanges(ranges) {
  const merged = [];
  for (const range of [...ranges].sort((a, b) => a.start - b.start)) {
    const previous = merged[merged.length - 1];
    if (previous && range.start <= previous.end) {
      previous.end = Math.max(previous.end, range.end);
      previous.candidateIds.push(range.id);
    } else {
      merged.push({ start: range.start, end: range.end, candidateIds: [range.id] });
    }
  }
  return merged;
}

/**
 * Estimate a conservative byte budget from source bitrates. These are estimates,
 * not measurements; the executing adapter must enforce a hard byte counter.
 */
export function buildSelectiveRenditionPlan({
  durationSeconds,
  candidates,
  maxSourceBytes = DEFAULT_MEDIA_BUDGET_BYTES,
  contextPadSeconds = 2,
  maxClips = 12,
  sourceSupportsRangedRenditions = false,
  sourceBitrateBps = 4_000_000,
  proxyBitrateBps = 180_000,
  reserveBytes = 10 * 1024 * 1024
}) {
  const duration = finiteNonNegative(durationSeconds, "durationSeconds");
  const budget = finiteNonNegative(maxSourceBytes, "maxSourceBytes");
  const pad = finiteNonNegative(contextPadSeconds, "contextPadSeconds");
  const sourceRate = finiteNonNegative(sourceBitrateBps, "sourceBitrateBps");
  const proxyRate = finiteNonNegative(proxyBitrateBps, "proxyBitrateBps");
  const reserve = finiteNonNegative(reserveBytes, "reserveBytes");
  if (!Array.isArray(candidates)) throw new TypeError("candidates must be an array.");
  const limit = Math.max(1, Math.min(50, Math.floor(Number(maxClips) || 12)));

  const proxyEstimatedBytes = Math.ceil(duration * proxyRate / 8);
  const usableBytes = Math.max(0, budget - reserve - proxyEstimatedBytes);
  const valid = candidates.map((candidate, index) => {
    const start = finiteNonNegative(candidate?.start, "candidate start");
    const end = finiteNonNegative(candidate?.end, "candidate end");
    if (end <= start || start >= duration) return null;
    return {
      id: String(candidate.id ?? "candidate-" + (index + 1)),
      start: Math.max(0, start - pad),
      end: Math.min(duration, end + pad),
      score: Number.isFinite(Number(candidate.editorialScore)) ? Number(candidate.editorialScore) : 0
    };
  }).filter(Boolean).sort((a, b) => b.score - a.score || a.start - b.start).slice(0, limit);

  // Greedily retain the strongest moments that fit the estimated remaining budget.
  const selected = [];
  let selectedRanges = [];
  let estimatedSourceBytes = 0;
  for (const candidate of valid) {
    const trial = mergeRanges([...selected, candidate]);
    const seconds = trial.reduce((sum, range) => sum + range.end - range.start, 0);
    const bytes = Math.ceil(seconds * sourceRate / 8 * 1.08);
    if (bytes <= usableBytes) {
      selected.push(candidate);
      selectedRanges = trial;
      estimatedSourceBytes = bytes;
    }
  }

  const selectedSeconds = selectedRanges.reduce((sum, range) => sum + range.end - range.start, 0);
  const estimatedTotalBytes = proxyEstimatedBytes + estimatedSourceBytes + reserve;
  const estimateFitsBudget = estimatedTotalBytes <= budget;
  const hasSelectedMoments = selectedRanges.length > 0;
  const executable = sourceSupportsRangedRenditions && hasSelectedMoments && estimateFitsBudget;

  return {
    budgetBytes: budget,
    reserveBytes: reserve,
    strategy: sourceSupportsRangedRenditions ? "proxy-then-selective-source-ranges" : "proxy-analysis-await-source-capability",
    analysisRendition: MEDIA_RENDITIONS.analysis,
    exportRendition: MEDIA_RENDITIONS.export,
    analysis: {
      purpose: "scene/transcript/moment discovery only",
      keepOriginalSource: false,
      estimatedBytes: proxyEstimatedBytes,
      note: "The 144p proxy is not suitable as the final visual source."
    },
    selectedSourceRanges: selectedRanges,
    selectedSourceSeconds: Math.round(selectedSeconds * 100) / 100,
    estimatedSourceBytes,
    estimatedTotalBytes,
    estimateFitsBudget,
    estimatedSavings: sourceSupportsRangedRenditions
      ? "Estimate only; actual savings and bytes must be measured by the source adapter."
      : "Not measurable yet: this source has no verified ranged-rendition adapter.",
    export: {
      requestedHeight: 720,
      sourceQualityRequired: "720p-or-better-when-available",
      upscalingAllowedOnlyAsFallback: true,
      note: "Upscaling a 144p proxy cannot restore lost detail."
    },
    executable,
    executionBlocker: !sourceSupportsRangedRenditions
      ? "A verified authorized source adapter is required."
      : !hasSelectedMoments
        ? "No selected moment fits the estimated media budget."
        : !estimateFitsBudget
          ? "Estimated media usage exceeds the job budget."
          : "A media worker must still enforce actual byte limits and perform the fetch/transcode."
  };
}
