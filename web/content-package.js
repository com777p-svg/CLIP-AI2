/**
 * CLIP AI — bilingual creator content package contract.
 *
 * This module validates and packages outputs produced by future AI workers.
 * It does not generate translations, captions, titles, or recommendations.
 * Supported publication languages are intentionally limited to Arabic and English.
 */
export const CONTENT_LANGUAGES = Object.freeze(['ar', 'en']);
export const CONTENT_PLATFORMS = Object.freeze(['youtube', 'tiktok', 'instagram', 'facebook']);

const cleanText = (value, label, { required = true, maxLength = 5000 } = {}) => {
  const text = String(value ?? '').trim();
  if (required && !text) throw new TypeError(label + ' is required.');
  if (text.length > maxLength) throw new RangeError(label + ' exceeds ' + maxLength + ' characters.');
  return text;
};

function normalizeLanguageMap(value, label, normalize) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    throw new TypeError(label + ' must contain Arabic and English versions.');
  }
  const keys = Object.keys(value).sort();
  if (keys.join(',') !== 'ar,en') {
    throw new TypeError(label + ' must contain exactly the supported languages: ar and en.');
  }
  return {
    ar: normalize(value.ar, label + '.ar'),
    en: normalize(value.en, label + '.en')
  };
}

function normalizeCopy(copy, label) {
  if (!copy || typeof copy !== 'object' || Array.isArray(copy)) {
    throw new TypeError(label + ' must be an object.');
  }
  const hooks = Array.isArray(copy.hookVariants) ? copy.hookVariants : [];
  if (!hooks.length || hooks.length > 5) {
    throw new RangeError(label + '.hookVariants must contain between 1 and 5 options.');
  }
  const hashtags = Array.isArray(copy.hashtags) ? copy.hashtags : [];
  if (hashtags.length > 30) throw new RangeError(label + '.hashtags supports at most 30 items.');
  return {
    title: cleanText(copy.title, label + '.title', { maxLength: 180 }),
    description: cleanText(copy.description, label + '.description', { maxLength: 5000 }),
    hookVariants: hooks.map((hook, index) => cleanText(hook, label + '.hookVariants[' + index + ']', { maxLength: 220 })),
    hashtags: hashtags.map((tag, index) => cleanText(tag, label + '.hashtags[' + index + ']', { maxLength: 80 }))
  };
}

/**
 * Builds a validated content package from completed worker outputs.
 * Each clip must have copy in both Arabic and English; source audio remains untouched.
 */
export function buildCreatorContentPackage({
  projectTitle,
  selectedClips,
  localizedCopy,
  platformRecommendations = [],
  sourceAudio = 'original'
}) {
  const title = cleanText(projectTitle, 'projectTitle', { maxLength: 180 });
  if (!Array.isArray(selectedClips) || selectedClips.length === 0) {
    throw new TypeError('selectedClips must contain at least one selected clip.');
  }
  const seenIds = new Set();
  const clips = selectedClips.map((clip, index) => {
    const id = cleanText(clip?.id, 'selectedClips[' + index + '].id', { maxLength: 120 });
    if (seenIds.has(id)) throw new TypeError('Duplicate clip id: ' + id);
    seenIds.add(id);
    const start = Number(clip.start), end = Number(clip.end);
    if (!Number.isFinite(start) || !Number.isFinite(end) || start < 0 || end <= start) {
      throw new TypeError('Invalid time range for clip ' + id + '.');
    }
    const copy = normalizeLanguageMap(localizedCopy?.[id], 'localizedCopy.' + id, normalizeCopy);
    return {
      id,
      start,
      end,
      editorialScore: Number.isFinite(Number(clip.editorialScore)) ? Number(clip.editorialScore) : null,
      languageVersions: {
        ar: { language: 'ar', ...copy.ar, audio: 'original' },
        en: { language: 'en', ...copy.en, audio: 'original' }
      }
    };
  });

  if (sourceAudio !== 'original') {
    throw new TypeError('CLIP AI preserves the original audio; dubbing and voice replacement are disabled.');
  }
  if (!Array.isArray(platformRecommendations)) throw new TypeError('platformRecommendations must be an array.');
  const platforms = platformRecommendations.map((item, index) => {
    if (!CONTENT_PLATFORMS.includes(item?.platform)) {
      throw new TypeError('Unsupported platform at recommendation ' + index + '.');
    }
    const aspectRatio = cleanText(item.aspectRatio, 'platformRecommendations[' + index + '].aspectRatio', { maxLength: 20 });
    const rationale = cleanText(item.rationale, 'platformRecommendations[' + index + '].rationale', { maxLength: 500 });
    return { platform: item.platform, aspectRatio, rationale };
  });

  return {
    schemaVersion: 1,
    packageType: 'bilingual-creator-content',
    projectTitle: title,
    supportedLanguages: [...CONTENT_LANGUAGES],
    clips,
    platformRecommendations: platforms,
    audioPolicy: { mode: 'preserve-original', dubbing: false, voiceReplacement: false },
    generationStatus: 'validated-worker-output',
    note: 'This package validates worker-produced content; it does not itself generate AI copy or translations.'
  };
}
