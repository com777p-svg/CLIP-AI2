/**
 * Local AI Brain workflow foundation.
 * Uses transcript heuristics only; never labels heuristic results as semantic AI.
 */
import { analyzeMomentCandidates } from './multimodal-moment-engine.js';

export function buildBrainReview({ segments, scenes = [], maxClips = 5 } = {}) {
  const analysis = analyzeMomentCandidates(segments, scenes, { maxClips });
  const moments = analysis.moments.slice(0, Math.max(1, Math.min(12, Number(maxClips) || 5)))
    .map(item => ({
      ...item,
      reason: item.reason || 'إشارات أولية من التفريغ والمشهد.'
    }));
  return {
    status: analysis.status,
    sourceSegments: segments.length,
    sceneSignals: analysis.sceneSignals,
    candidatesEvaluated: analysis.candidatesEvaluated,
    moments,
    methodology: analysis.methodology,
    warning: analysis.warning
  };
}

export function buildEditableCreatorDraft({ projectTitle = 'مشروعي', moment, platform = 'tiktok' } = {}) {
  if (!moment || !Number.isFinite(Number(moment.start)) || !Number.isFinite(Number(moment.end)) || Number(moment.end) <= Number(moment.start)) {
    throw new TypeError('A valid reviewed moment is required.');
  }
  const excerpt = String(moment.excerpt || '').trim();
  const safeTitle = String(projectTitle || 'مشروعي').trim().slice(0, 120);
  const short = Number(moment.end) - Number(moment.start) <= 90;
  const vertical = ['tiktok', 'instagram', 'youtube-shorts', 'facebook-reels'].includes(platform);
  return {
    momentId: String(moment.id || 'moment'),
    range: { start: Number(moment.start), end: Number(moment.end) },
    platform,
    aspectRatio: vertical ? '9:16' : '16:9',
    rationale: vertical ? 'تنسيق عمودي مناسب لمعاينة مقطع قصير؛ راجع القص قبل التصدير.' : 'تنسيق أفقي مناسب للمحتوى الأطول أو العرض التقليدي.',
    arabic: {
      title: 'لحظة من ' + safeTitle,
      description: excerpt ? 'مقتطف من الفيديو: ' + excerpt : 'أضف وصفًا يشرح سياق هذه اللحظة.',
      hooks: ['شاهد هذه اللحظة!', 'ما رأيك في هذه اللقطة؟'],
      hashtags: ['#مقاطع', '#CLIPAI']
    },
    english: {
      title: 'A moment from ' + safeTitle,
      description: excerpt ? 'A moment from the video: ' + excerpt : 'Add a short description explaining this moment.',
      hooks: ['Watch this moment!', 'What do you think of this clip?'],
      hashtags: ['#clips', '#CLIPAI']
    },
    status: 'editable-template',
    note: 'نصوص قابلة للتحرير وليست ترجمة آلية أو كتابة مولّدة بنموذج AI.'
  };
}

export function buildCreatorPackageDraft({ projectTitle, moments, platform = 'tiktok' } = {}) {
  if (!Array.isArray(moments) || !moments.length) throw new TypeError('At least one reviewed moment is required.');
  return {
    schemaVersion: 1,
    status: 'editable-draft',
    projectTitle: String(projectTitle || 'مشروعي').trim(),
    languages: ['ar', 'en'],
    audio: 'original',
    clips: moments.map(moment => buildEditableCreatorDraft({ projectTitle, moment, platform })),
    disclaimer: 'مسودة تحريرية. راجع النصوص والتوقيتات بنفسك؛ لا يوجد اتصال بمزود AI دلالي أو خدمة ترجمة في هذه النسخة.'
  };
}
