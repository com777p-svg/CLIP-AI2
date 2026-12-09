const clamp = (value, min, max) => Math.max(min, Math.min(max, Number(value) || 0));
const clean = value => String(value ?? "").trim().slice(0, 500);
const tokenize = value => new Set(clean(value).toLocaleLowerCase().replace(/[^\p{L}\p{N}]+/gu, " ").split(/\s+/).filter(word => word.length > 2));

export function createEditorialExample({ moments = [], edit = {}, rating, note = "", createdAt = Date.now() } = {}) {
  if (!["strong", "average", "weak"].includes(rating)) throw new TypeError("A valid final-edit rating is required.");
  const selected = moments.slice(0, 12).map(moment => ({
    start: clamp(moment.start, 0, 1e7),
    end: clamp(moment.end, 0, 1e7),
    excerpt: clean(moment.excerpt || moment.summary || moment.hook),
    localScore: clamp(moment.localSignalScore ?? moment.score, 0, 100),
    providerScore: moment.providerScore == null ? null : clamp(moment.providerScore, 0, 100),
    visualEvidence: clean(moment.visualEvidence)
  })).filter(moment => moment.end > moment.start);
  if (!selected.length) throw new TypeError("At least one selected moment is required to learn from an edit.");
  const recipe = {
    aspectRatio: ["9:16", "16:9", "1:1"].includes(edit.aspectRatio) ? edit.aspectRatio : "unknown",
    quality: clamp(edit.quality, 144, 2160),
    framing: ["contain", "cover", "blur"].includes(edit.framing) ? edit.framing : "unknown",
    fps: clamp(edit.fps, 1, 120),
    brightness: clamp(edit.brightness, -1, 1),
    contrast: clamp(edit.contrast, 0, 3),
    saturation: clamp(edit.saturation, 0, 3),
    hasMusic: Boolean(edit.hasMusic),
    musicVolume: clamp(edit.musicVolume, 0, 1),
    watermark: Boolean(edit.watermark),
    clipCount: clamp(edit.clipCount, 1, 100),
    totalDuration: clamp(edit.totalDuration, 0, 3600),
    clipRanges: Array.isArray(edit.clips) ? edit.clips.slice(0, 30).map((clip, index) => ({ order: index + 1, start: clamp(clip.start, 0, 1e7), end: clamp(clip.end, 0, 1e7) })).filter(clip => clip.end > clip.start) : []
  };
  return { version: 1, rating, note: clean(note), moments: selected, edit: recipe, createdAt: Number(createdAt) || Date.now() };
}

export function applyEditorialLearning(moments = [], examples = []) {
  const usable = examples.filter(example => example && ["strong", "average", "weak"].includes(example.rating));
  return moments.map(moment => {
    const words = tokenize([moment.excerpt, moment.visualEvidence, moment.reason, moment.hook].filter(Boolean).join(" "));
    const duration = Math.max(0.1, Number(moment.end) - Number(moment.start));
    const matches = usable.map(example => {
      const best = example.moments.reduce((result, sample) => {
        const pastWords = tokenize([sample.excerpt, sample.visualEvidence].filter(Boolean).join(" "));
        const overlap = [...words].filter(word => pastWords.has(word)).length;
        const similarity = overlap / Math.max(1, Math.min(words.size, pastWords.size));
        const durationFit = Math.max(0, 1 - Math.abs(duration - (sample.end - sample.start)) / Math.max(duration, sample.end - sample.start, 1));
        const combined = similarity * 0.8 + durationFit * 0.2;
        return combined > result.score ? { score: combined, similarity, durationFit, sample } : result;
      }, { score: 0, similarity: 0, durationFit: 0, sample: null });
      return { ...best, rating: example.rating, note: example.note, edit: example.edit };
    }).filter(match => match.score >= 0.24).sort((a, b) => b.score - a.score).slice(0, 3);
    const learningAdjustment = matches.reduce((sum, match) => {
      const weight = match.rating === "strong" ? 12 : match.rating === "weak" ? -15 : 0;
      return sum + weight * match.score;
    }, 0);
    const baseScore = clamp(moment.score, 0, 100);
    return {
      ...moment,
      score: Math.round(clamp(baseScore + learningAdjustment, 0, 100)),
      editorialLearning: matches.length ? {
        examplesMatched: matches.length,
        adjustment: Math.round(learningAdjustment),
        strongestExample: matches[0].rating,
        editRecipe: matches.find(match => match.rating === "strong")?.edit || null
      } : null
    };
  });
}

export function summarizeEditorialExperience(examples = []) {
  const strong = examples.filter(example => example?.rating === "strong" && example.edit);
  if (!strong.length) return null;
  const mostCommon = key => {
    const counts = new Map();
    for (const item of strong) counts.set(item.edit[key], (counts.get(item.edit[key]) || 0) + 1);
    return [...counts].sort((a, b) => b[1] - a[1])[0]?.[0] ?? null;
  };
  const average = key => strong.reduce((sum, item) => sum + Number(item.edit[key] || 0), 0) / strong.length;
  return {
    examples: strong.length,
    preferredAspectRatio: mostCommon("aspectRatio"),
    preferredFraming: mostCommon("framing"),
    preferredFps: mostCommon("fps"),
    preferredMusic: strong.filter(item => item.edit.hasMusic).length >= strong.length / 2,
    averageBrightness: Number(average("brightness").toFixed(2)),
    averageContrast: Number(average("contrast").toFixed(2)),
    averageSaturation: Number(average("saturation").toFixed(2)),
    preferredQuality: Number(mostCommon("quality")) || 720,
    averageMusicVolume: Number(average("musicVolume").toFixed(2)),
    note: "تفضيلات مستنتجة من تقييمات المونتاج السابقة؛ اقتراحات وليست إعدادات إلزامية."
  };
}
