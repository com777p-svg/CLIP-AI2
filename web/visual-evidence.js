/**
 * Extract a bounded set of still frames from the selected local video.
 * The source video remains in the browser; only consented JPEG stills are returned.
 */
export async function extractVisualEvidenceFrames(video, candidateTimes = [], options = {}) {
  if (!video || !(video instanceof HTMLVideoElement) || !video.src) throw new Error("اختر الفيديو في المعاينة أولاً.");
  const maxFrames = Math.max(1, Math.min(6, Number(options.maxFrames) || 6));
  const maxDimension = Math.max(160, Math.min(512, Number(options.maxDimension) || 384));
  const quality = Math.max(0.3, Math.min(0.65, Number(options.quality) || 0.48));
  const duration = Number(video.duration);
  if (!Number.isFinite(duration) || duration <= 0 || video.readyState < 2) throw new Error("انتظر حتى يصبح الفيديو جاهزًا ثم أعد المحاولة.");
  const valid = candidateTimes.map(Number).filter(time => Number.isFinite(time) && time >= 0 && time < duration);
  const times = [...new Set(valid.map(time => Math.max(0, Math.min(duration - 0.08, time))))].sort((a,b)=>a-b);
  const chosen = [];
  if (times.length) {
    const stride = Math.max(1, Math.ceil(times.length / maxFrames));
    for (let i = 0; i < times.length && chosen.length < maxFrames; i += stride) chosen.push(times[i]);
  } else {
    for (let i = 0; i < maxFrames; i++) chosen.push(duration * (i + 0.5) / maxFrames);
  }
  const originalTime = video.currentTime, wasPaused = video.paused;
  const canvas = document.createElement("canvas");
  const scale = Math.min(1, maxDimension / Math.max(video.videoWidth, video.videoHeight));
  canvas.width = Math.max(2, Math.round(video.videoWidth * scale));
  canvas.height = Math.max(2, Math.round(video.videoHeight * scale));
  const context = canvas.getContext("2d", { alpha: false });
  if (!context) throw new Error("تعذر تجهيز الصور المصغرة.");
  const seek = time => new Promise((resolve, reject) => {
    if (Math.abs(video.currentTime - time) < 0.04) return resolve();
    const timer = setTimeout(() => { cleanup(); reject(new Error("انتهت مهلة استخراج إطار الفيديو.")); }, 12000);
    const cleanup = () => { clearTimeout(timer); video.removeEventListener("seeked", done); video.removeEventListener("error", fail); };
    const done = () => { cleanup(); resolve(); };
    const fail = () => { cleanup(); reject(new Error("تعذر قراءة أحد إطارات الفيديو.")); };
    video.addEventListener("seeked", done, { once: true });
    video.addEventListener("error", fail, { once: true });
    video.currentTime = time;
  });
  try {
    video.pause();
    const frames = [];
    for (const time of chosen) {
      await seek(time);
      context.drawImage(video, 0, 0, canvas.width, canvas.height);
      const data = (canvas.toDataURL("image/jpeg", quality).split(",")[1] || "");
      if (data.length <= 100000) frames.push({ time: Math.round(time * 10) / 10, mimeType: "image/jpeg", data });
    }
    return frames;
  } finally {
    try { await seek(Math.min(originalTime, duration - 0.05)); } catch {}
    if (!wasPaused) video.play().catch(() => {});
    canvas.width = 1; canvas.height = 1;
  }
}
