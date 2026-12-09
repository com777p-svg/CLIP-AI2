const clean = value => String(value ?? "").trim();

export function normalizeCollectiveFeedback(body) {
  if (body?.consent !== true) throw new Error("الموافقة الصريحة مطلوبة قبل مشاركة الخبرة.");
  const examples = Array.isArray(body.examples) ? body.examples.slice(0, 10) : [];
  if (!examples.length) throw new Error("لا توجد أمثلة مونتاج صالحة للمشاركة.");
  return examples.map(example => {
    const rating = ["strong", "average", "weak"].includes(example?.rating) ? example.rating : "";
    if (!rating) throw new Error("تقييم المونتاج غير صالح.");
    const edit = example?.edit || {};
    const aspectRatio = ["9:16", "16:9", "1:1"].includes(edit.aspectRatio) ? edit.aspectRatio : "unknown";
    const framing = ["contain", "cover", "blur"].includes(edit.framing) ? edit.framing : "unknown";
    const quality = Math.max(144, Math.min(2160, Number(edit.quality) || 720));
    const fps = Math.max(1, Math.min(120, Number(edit.fps) || 30));
    const clipCount = Math.max(1, Math.min(100, Math.round(Number(edit.clipCount) || 1)));
    const totalDuration = Math.max(0, Math.min(3600, Number(edit.totalDuration) || 0));
    const averageClipDuration = totalDuration && clipCount ? totalDuration / clipCount : 0;
    const brightness = Math.max(-1, Math.min(1, Number(edit.brightness) || 0));
    const contrast = Math.max(0, Math.min(3, Number(edit.contrast) || 1));
    const saturation = Math.max(0, Math.min(3, Number(edit.saturation) || 1));
    const musicVolume = Math.max(0, Math.min(1, Number(edit.musicVolume) || 0));
    const qualityBand = quality < 480 ? "low" : quality < 1080 ? "medium" : "high";
    const fpsBand = fps < 25 ? "low" : fps <= 30 ? "standard" : "high";
    const durationBand = averageClipDuration < 15 ? "short" : averageClipDuration < 45 ? "medium" : "long";
    const bucket = [aspectRatio, framing, qualityBand, fpsBand, durationBand,
      edit.hasMusic ? "music" : "no-music", edit.watermark ? "watermark" : "clean"].join("_");
    return {
      bucket, rating, aspectRatio, framing, qualityBand, fpsBand, durationBand,
      hasMusic: Boolean(edit.hasMusic), watermark: Boolean(edit.watermark),
      clipCount, totalDuration, averageClipDuration, brightness, contrast, saturation, musicVolume
    };
  });
}

export function collectiveBucketUpdate(previous = {}, example) {
  const next = { ...previous };
  next.total = (Number(previous.total) || 0) + 1;
  next.strong = (Number(previous.strong) || 0) + (example.rating === "strong" ? 1 : 0);
  next.average = (Number(previous.average) || 0) + (example.rating === "average" ? 1 : 0);
  next.weak = (Number(previous.weak) || 0) + (example.rating === "weak" ? 1 : 0);
  for (const field of ["averageClipDuration", "brightness", "contrast", "saturation", "musicVolume"]) {
    next[field + "Sum"] = (Number(previous[field + "Sum"]) || 0) + example[field];
  }
  next.updatedAt = new Date().toISOString();
  return next;
}

export function presentCollectiveGuidance(documents = []) {
  return documents.map(document => {
    const data = document.data || document;
    const total = Number(data.total) || 0;
    if (!total) return null;
    return {
      pattern: document.id || data.bucket || "unknown",
      sampleCount: total,
      strongRate: Number((Number(data.strong || 0) / total).toFixed(3)),
      weakRate: Number((Number(data.weak || 0) / total).toFixed(3)),
      preferred: {
        averageClipDuration: Number(((data.averageClipDurationSum || 0) / total).toFixed(1)),
        brightness: Number(((data.brightnessSum || 0) / total).toFixed(2)),
        contrast: Number(((data.contrastSum || 0) / total).toFixed(2)),
        saturation: Number(((data.saturationSum || 0) / total).toFixed(2)),
        musicVolume: Number(((data.musicVolumeSum || 0) / total).toFixed(2))
      }
    };
  }).filter(Boolean).sort((a, b) => b.sampleCount - a.sampleCount).slice(0, 30);
}
