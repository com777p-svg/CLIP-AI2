/** Build a deterministic FFmpeg frame filter for social-video exports. */
export function buildFrameFilter({ width, height, brightness = 0, contrast = 1, saturation = 1, fps = 30, fit = "contain" } = {}) {
  const w = Math.max(2, Math.round(Number(width) / 2) * 2);
  const h = Math.max(2, Math.round(Number(height) / 2) * 2);
  const b = Math.max(-1, Math.min(1, Number(brightness) || 0));
  const c = Math.max(0, Math.min(3, Number(contrast) || 1));
  const s = Math.max(0, Math.min(3, Number(saturation) || 1));
  const rate = Math.max(1, Math.min(120, Number(fps) || 30));
  const scale = fit === "cover"
    ? `scale=${w}:${h}:force_original_aspect_ratio=increase,crop=${w}:${h}`
    : `scale=${w}:${h}:force_original_aspect_ratio=decrease,pad=${w}:${h}:(ow-iw)/2:(oh-ih)/2`;
  return `eq=brightness=${b}:contrast=${c}:saturation=${s},${scale},setsar=1,fps=${rate}`;
}
