/**
 * CLIP AI candidate fusion engine.
 * Combines transcript cue windows with measured visual scene-change timestamps.
 * This is explainable signal fusion, not semantic or generative AI.
 */
import { suggestTranscriptMoments } from './transcript-moment-scan.js';

const clamp = (n, min = 0, max = 1) => Math.max(min, Math.min(max, Number(n) || 0));

function normalizeScenes(scenes) {
  if (!Array.isArray(scenes)) return [];
  return scenes.map((scene) => ({
    time: Number(scene.time),
    visualChangeScore: clamp(scene.visualChangeScore)
  })).filter((scene) => Number.isFinite(scene.time) && scene.time >= 0)
    .sort((a, b) => a.time - b.time);
}

function countWords(text) {
  return String(text || '').trim().split(/\s+/).filter(Boolean).length;
}

/**
 * Creates ranked review candidates. A visual transition near a transcript window
 * is supporting evidence only; a cut by itself is never treated as a good moment.
 */
export function analyzeMomentCandidates(segments, scenes = [], options = {}) {
  if (!Array.isArray(segments) || !segments.length) {
    throw new TypeError('Transcript segments are required.');
  }
  const transcript = suggestTranscriptMoments(segments, {
    maxSuggestions: Math.max(1, Math.min(20, Number(options.maxCandidates) || 12)),
    minSeconds: options.minSeconds ?? 8,
    maxSeconds: options.maxSeconds ?? 50,
    minGapSeconds: options.minGapSeconds ?? 12
  });
  const visual = normalizeScenes(scenes);
  const tolerance = Math.max(2, Number(options.sceneToleranceSeconds) || 8);
  const candidates = (transcript.suggestions || []).map((item, index) => {
    const nearby = visual.filter(scene => scene.time >= item.start - tolerance && scene.time <= item.end + tolerance);
    const strongestVisual = nearby.reduce((best, scene) => Math.max(best, scene.visualChangeScore), 0);
    const textSignal = clamp((Number(item.heuristicScore) || 0) / 100);
    const visualSignal = clamp(strongestVisual / 0.5);
    const visualSupport = nearby.length ? Math.min(1, visualSignal) : 0;
    const combined = visual.length
      ? (textSignal * 0.78 + visualSupport * 0.22) * 100
      : textSignal * 100;
    const excerpt = String(item.text || '').trim();
    const reasons = ['إشارات كلمات وتوقيت من التفريغ'];
    if (nearby.length) reasons.push('تغيّر بصري قريب (' + nearby.length + ')');
    else if (visual.length) reasons.push('لا يوجد تغيّر بصري قريب');
    return {
      id: 'fused-moment-' + (index + 1),
      start: Number(item.start), end: Number(item.end),
      score: Math.round(combined * 10) / 10,
      transcriptScore: Number(item.heuristicScore) || 0,
      visualSupportCount: nearby.length,
      visualSignal: Math.round(visualSupport * 100),
      excerpt,
      wordCount: countWords(excerpt),
      evidence: reasons,
      reason: reasons.join(' + '),
      confidence: visual.length ? 'multi-signal-heuristic' : 'transcript-only-heuristic'
    };
  });
  candidates.sort((a, b) => b.score - a.score);
  const selected = [];
  const gap = Math.max(0, Number(options.minGapSeconds) || 15);
  for (const candidate of candidates) {
    if (selected.some(item => candidate.start < item.end + gap && candidate.end > item.start - gap)) continue;
    selected.push(candidate);
    if (selected.length >= Math.max(1, Math.min(12, Number(options.maxClips) || 8))) break;
  }
  return {
    status: visual.length ? 'multi-signal-heuristic' : 'transcript-only-heuristic',
    candidatesEvaluated: candidates.length,
    sceneSignals: visual.length,
    moments: selected,
    methodology: visual.length
      ? 'دمج إشارات التفريغ مع تغيّرات المشهد القريبة؛ لا يفهم المعنى أو يقرر جودة المحتوى بنفسه.'
      : 'ترتيب أولي من التفريغ فقط؛ لم تُرفق نتائج فحص المشاهد.',
    warning: 'النتائج اقتراحات قابلة للمراجعة وليست فهمًا دلاليًا أو قرار نشر آليًا.'
  };
}
