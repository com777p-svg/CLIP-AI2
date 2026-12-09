/**
 * CLIP AI Engine — analysis result utilities.
 * This module consumes measured results from a connected AI worker; it does not
 * claim to analyze media by itself. It reuses one analysis for ranking and
 * bilingual subtitles while preserving source audio unchanged.
 */
export const SUPPORTED_LANGUAGES = Object.freeze(['ar', 'en']);
const clamp01 = (value) => Math.max(0, Math.min(1, Number(value) || 0));

export function normalizeTranscriptSegments(segments, sourceLanguage) {
  if (!SUPPORTED_LANGUAGES.includes(sourceLanguage)) throw new TypeError('sourceLanguage must be "ar" or "en".');
  if (!Array.isArray(segments)) throw new TypeError('segments must be an array.');
  return segments.map((segment, index) => {
    const start = Number(segment.start), end = Number(segment.end);
    const originalText = String(segment.originalText ?? segment.text ?? '').trim();
    if (!Number.isFinite(start) || !Number.isFinite(end) || start < 0 || end <= start) {
      throw new TypeError('Invalid timestamps in transcript segment ' + index + '.');
    }
    if (!originalText) throw new TypeError('Transcript segment ' + index + ' has no original text.');
    return {
      id: String(segment.id ?? ('segment-' + (index + 1))),
      start, end, originalText,
      translatedText: String(segment.translatedText ?? '').trim()
    };
  });
}

/** Creates source and translated subtitle tracks. No audio is synthesized or replaced. */
export function createBilingualSubtitleTracks(segments, sourceLanguage) {
  const normalized = normalizeTranscriptSegments(segments, sourceLanguage);
  const targetLanguage = sourceLanguage === 'ar' ? 'en' : 'ar';
  const missingTranslations = normalized.filter((segment) => !segment.translatedText);
  return {
    sourceLanguage, targetLanguage,
    sourceTrack: {
      language: sourceLanguage,
      label: sourceLanguage === 'ar' ? 'العربية الأصلية' : 'Original English',
      segments: normalized.map(({ id, start, end, originalText }) => ({ id, start, end, text: originalText }))
    },
    translatedTrack: {
      language: targetLanguage,
      label: targetLanguage === 'ar' ? 'الترجمة العربية' : 'English translation',
      ready: missingTranslations.length === 0,
      missingTranslationCount: missingTranslations.length,
      segments: normalized.map(({ id, start, end, translatedText }) => ({ id, start, end, text: translatedText }))
    },
    audio: { mode: 'preserve-original', sourceLanguage, dubbing: false, voiceReplacement: false }
  };
}

const SCORE_WEIGHTS = Object.freeze({
  hookStrength: 0.22, storyClarity: 0.18, curiosity: 0.16,
  emotionalImpact: 0.14, standaloneContext: 0.14,
  audioClarity: 0.08, visualQuality: 0.08
});

/** Estimates editorial potential from metrics measured by the AI analyzer. */
export function scoreClipCandidate(candidate) {
  const metrics = candidate?.metrics ?? {};
  let weighted = 0, totalWeight = 0;
  for (const [key, weight] of Object.entries(SCORE_WEIGHTS)) {
    if (metrics[key] === undefined || metrics[key] === null) continue;
    weighted += clamp01(metrics[key]) * weight;
    totalWeight += weight;
  }
  if (totalWeight === 0) throw new TypeError('Candidate has no measured quality metrics.');
  const duplicatePenalty = clamp01(metrics.duplicateSimilarity ?? 0) * 0.12;
  const contextPenalty = clamp01(metrics.missingContextRisk ?? 0) * 0.16;
  const score = Math.max(0, Math.min(100, ((weighted / totalWeight) - duplicatePenalty - contextPenalty) * 100));
  return { ...candidate, editorialScore: Math.round(score * 10) / 10 };
}

/** Selects diverse moments from worker-detected candidates; it does not detect moments itself. */
export function rankAndSelectClips(candidates, options = {}) {
  if (!Array.isArray(candidates)) throw new TypeError('candidates must be an array.');
  const maxClipsValue = Number(options.maxClips);
  const minScoreValue = Number(options.minScore);
  const minGapValue = Number(options.minGapSeconds);
  const maxClips = Math.max(1, Math.min(50, Number.isFinite(maxClipsValue) && maxClipsValue > 0 ? Math.floor(maxClipsValue) : 12));
  const minScore = Math.max(0, Math.min(100, Number.isFinite(minScoreValue) ? minScoreValue : 55));
  const minGapSeconds = Math.max(0, Number.isFinite(minGapValue) ? minGapValue : 20);
  const ranked = [];
  let rejectedInvalid = 0;
  for (const candidate of candidates) {
    const start = Number(candidate?.start), end = Number(candidate?.end);
    if (!candidate || !Number.isFinite(start) || !Number.isFinite(end) || start < 0 || end <= start) {
      rejectedInvalid++;
      continue;
    }
    try {
      ranked.push(scoreClipCandidate(candidate));
    } catch {
      rejectedInvalid++;
    }
  }
  ranked.sort((a, b) => b.editorialScore - a.editorialScore);
  const selected = [];
  for (const candidate of ranked) {
    if (candidate.editorialScore < minScore || selected.length >= maxClips) continue;
    const start = Number(candidate.start), end = Number(candidate.end);
    const tooClose = selected.some((chosen) =>
      start < Number(chosen.end) + minGapSeconds && end > Number(chosen.start) - minGapSeconds
    );
    if (!tooClose) selected.push(candidate);
  }
  return {
    candidatesEvaluated: ranked.length, selected,
    rejectedInvalid,
    rejectedBelowThreshold: ranked.filter((item) => item.editorialScore < minScore).length,
    scoringNote: 'Editorial potential estimate only; not a prediction or guarantee of reach.'
  };
}

/** Builds two language outputs from one analysis, using the same ranges and original audio. */
export function buildBilingualProjectManifest({ sourceLanguage, transcript, selectedClips }) {
  const subtitles = createBilingualSubtitleTracks(transcript, sourceLanguage);
  if (!Array.isArray(selectedClips)) throw new TypeError('selectedClips must be an array.');
  return {
    schemaVersion: 1, analysisPasses: 1, sourceLanguage,
    selectedClips: selectedClips.map((clip) => ({
      id: String(clip.id), start: Number(clip.start), end: Number(clip.end),
      editorialScore: Number(clip.editorialScore)
    })),
    outputs: [
      { language: sourceLanguage, subtitleTrack: subtitles.sourceTrack, audio: 'original' },
      { language: subtitles.targetLanguage, subtitleTrack: subtitles.translatedTrack, audio: 'original' }
    ],
    audioPolicy: subtitles.audio,
    translationReady: subtitles.translatedTrack.ready
  };
}


/**
 * Fuses our local transcript/scene signal engine with semantic provider suggestions.
 * Provider moments remain primary; local signals add corroboration and may surface
 * strong local-only candidates with an explicit label instead of pretending a
 * provider reviewed them.
 */
export function fuseBrainAnalyses({ localMoments = [], providerMoments = [], maxClips = 12, minGapSeconds = 10, visualFrames = [] } = {}) {
  if (!Array.isArray(localMoments) || !Array.isArray(providerMoments)) {
    throw new TypeError('localMoments and providerMoments must be arrays.');
  }
  const local = localMoments.filter(item =>
    Number.isFinite(Number(item?.start)) && Number.isFinite(Number(item?.end)) &&
    Number(item.end) > Number(item.start)
  );
  const providers = providerMoments.filter(item =>
    Number.isFinite(Number(item?.start)) && Number.isFinite(Number(item?.end)) &&
    Number(item.end) > Number(item.start)
  );
  const usedLocal = new Set();
  const fused = providers.map((item, index) => {
    const start = Number(item.start), end = Number(item.end);
    let best = null, bestRatio = 0;
    local.forEach((candidate, localIndex) => {
      const overlap = Math.max(0, Math.min(end, Number(candidate.end)) - Math.max(start, Number(candidate.start)));
      const shorter = Math.min(end - start, Number(candidate.end) - Number(candidate.start));
      const ratio = shorter > 0 ? overlap / shorter : 0;
      if (ratio > bestRatio) { bestRatio = ratio; best = { candidate, localIndex }; }
    });
    const corroborated = Boolean(best && bestRatio >= 0.25);
    if (corroborated) usedLocal.add(best.localIndex);
    const localScore = corroborated ? Math.max(0, Math.min(100, Number(best.candidate.score) || 0)) : null;
    const providerScore = Math.max(0, Math.min(100, (Number(item.confidence) || 0) * 100));
    const score = corroborated
      ? Math.round(providerScore * 0.75 + localScore * 0.25)
      : Math.round(providerScore);
    const localEvidence = corroborated ? (best.candidate.reason || 'إشارات المحرك المحلي') : '';
    return {
      ...item,
      id: String(item.id || ('hybrid-moment-' + (index + 1))),
      excerpt: String(item.summary || item.hook || (corroborated ? best.candidate.excerpt : '') || ''),
      score,
      providerScore: Math.round(providerScore),
      localSignalScore: localScore,
      fusion: corroborated ? 'provider-plus-local' : 'provider-only',
      reason: [item.reason, localEvidence].filter(Boolean).join(' · '),
      source: corroborated ? 'hybrid-analysis' : 'provider-analysis'
    };
  });

  local.forEach((candidate, index) => {
    if (usedLocal.has(index)) return;
    const score = Math.round(Math.max(0, Math.min(100, Number(candidate.score) || 0)) * 0.65);
    if (score < 45) return;
    fused.push({
      ...candidate,
      id: String(candidate.id || ('local-moment-' + (index + 1))),
      excerpt: String(candidate.excerpt || ''),
      score,
      providerScore: null,
      localSignalScore: Number(candidate.score) || 0,
      fusion: 'local-only',
      source: 'local-signal-only',
      reason: (candidate.reason || 'إشارات المحرك المحلي') + ' · لم يؤكدها مزود AI'
    });
  });

  fused.sort((a, b) => b.score - a.score);
  const selected = [];
  const gap = Math.max(0, Number(minGapSeconds) || 0);
  const limit = Math.max(1, Math.min(30, Number(maxClips) || 12));
  for (const candidate of fused) {
    if (selected.some(chosen =>
      Number(candidate.start) < Number(chosen.end) + gap &&
      Number(candidate.end) > Number(chosen.start) - gap
    )) continue;
    selected.push(candidate);
    if (selected.length >= limit) break;
  }
  return {
    moments: selected,
    candidatesEvaluated: fused.length,
    providerMoments: providers.length,
    localMoments: local.length,
    corroboratedMoments: fused.filter(item => item.fusion === 'provider-plus-local').length,
    localOnlyMoments: fused.filter(item => item.fusion === 'local-only').length,
    methodology: visualFrames.length ? 'دمج اقتراحات مزود AI مع محرك CLIP AI المحلي، وإشارات التفريغ وتغيّر المشاهد، و' + visualFrames.length + ' إطارات بصرية ثابتة؛ مع تمييز النتائج غير المؤكدة.' : 'دمج اقتراحات مزود AI مع إشارات CLIP AI المحلية للتفريغ وتغيّر المشاهد، مع تمييز النتائج غير المؤكدة من المزود.',
    warning: visualFrames.length ? 'حلّل النموذج التفريغ واقتراحات CLIP AI و' + visualFrames.length + ' إطارات ثابتة مختارة؛ لم يشاهد الفيديو كاملًا ولم يسمع الصوت.' : 'حلّل النموذج التفريغ والتوقيتات وإشارات تغيّر المشهد فقط؛ لم تُرسل إليه صور ولم يشاهد الفيديو.'
  };
}
