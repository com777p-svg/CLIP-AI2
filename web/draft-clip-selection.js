/**
 * Draft clip-range selection from transcript heuristic suggestions.
 * This is a review aid, not semantic AI or a prediction of social performance.
 */
export function buildDraftClipRanges(suggestions, durationSeconds, {
  maxClips = 5,
  minHeuristicScore = 45,
  paddingBeforeSeconds = 1.5,
  paddingAfterSeconds = 2,
  minimumGapSeconds = 8,
  minimumDurationSeconds = 5
} = {}) {
  const duration = Number(durationSeconds);
  if (!Number.isFinite(duration) || duration <= 0) throw new TypeError('durationSeconds must be positive.');
  if (!Array.isArray(suggestions)) throw new TypeError('suggestions must be an array.');
  const limit = Math.max(1, Math.min(20, Math.floor(Number(maxClips) || 5)));
  const before = Math.max(0, Number(paddingBeforeSeconds) || 0);
  const after = Math.max(0, Number(paddingAfterSeconds) || 0);
  const gap = Math.max(0, Number(minimumGapSeconds) || 0);
  const minDuration = Math.max(1, Number(minimumDurationSeconds) || 5);

  const candidates = suggestions.map((item, index) => {
    const start = Number(item?.start), end = Number(item?.end);
    const score = Number(item?.heuristicScore);
    if (!Number.isFinite(start) || !Number.isFinite(end) || end <= start) return null;
    if (!Number.isFinite(score) || score < minHeuristicScore || end - start < minDuration) return null;
    const paddedStart = Math.max(0, start - before);
    const paddedEnd = Math.min(duration, end + after);
    if (paddedEnd - paddedStart < minDuration) return null;
    return {
      start: paddedStart,
      end: paddedEnd,
      heuristicScore: score,
      sourceSuggestionIndex: index,
      excerpt: String(item.text ?? '').trim()
    };
  }).filter(Boolean).sort((a, b) => b.heuristicScore - a.heuristicScore);

  const selected = [];
  for (const candidate of candidates) {
    const overlaps = selected.some(item =>
      candidate.start < item.end + gap && candidate.end > item.start - gap
    );
    if (overlaps) continue;
    selected.push(candidate);
    if (selected.length >= limit) break;
  }
  return selected.sort((a, b) => a.start - b.start).map((item, index) => ({
    ...item,
    draftIndex: index + 1,
    durationSeconds: Number((item.end - item.start).toFixed(2))
  }));
}
