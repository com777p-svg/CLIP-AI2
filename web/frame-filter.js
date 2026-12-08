/** Build a deterministic FFmpeg frame filter for social-video exports. */
const clamp = (value, fallback, min, max) => {
  const number = Number(value);
  return Math.max(min, Math.min(max, Number.isFinite(number) ? number : fallback));
};

export function buildFrameFilter({ width, height, brightness = 0, contrast = 1, saturation = 1, fps = 30, fit = "contain" } = {}) {
  const rawWidth = Number(width), rawHeight = Number(height);
  if (!Number.isFinite(rawWidth) || !Number.isFinite(rawHeight) || rawWidth < 2 || rawHeight < 2) {
    throw new TypeError("width and height must be finite values of at least 2 pixels.");
  }
  const w = Math.max(2, Math.round(rawWidth / 2) * 2);
  const h = Math.max(2, Math.round(rawHeight / 2) * 2);
  const b = clamp(brightness, 0, -1, 1);
  const c = clamp(contrast, 1, 0, 3);
  const s = clamp(saturation, 1, 0, 3);
  const rate = clamp(fps, 30, 1, 120);
  const scale = fit === "cover"
    ? `scale=${w}:${h}:force_original_aspect_ratio=increase,crop=${w}:${h}`
    : `scale=${w}:${h}:force_original_aspect_ratio=decrease,pad=${w}:${h}:(ow-iw)/2:(oh-ih)/2`;
  return `eq=brightness=${b}:contrast=${c}:saturation=${s},${scale},setsar=1,fps=${rate}`;
}
