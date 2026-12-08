/** Convert timestamped transcript segments into SubRip subtitles. */
export function formatSrtTimestamp(seconds) {
  const value = Math.max(0, Number(seconds) || 0);
  const millis = Math.round(value * 1000);
  const hours = Math.floor(millis / 3600000);
  const minutes = Math.floor((millis % 3600000) / 60000);
  const secs = Math.floor((millis % 60000) / 1000);
  const ms = millis % 1000;
  return [hours, minutes, secs].map(n => String(n).padStart(2, "0")).join(":") + "," + String(ms).padStart(3, "0");
}

export function buildSrt(segments) {
  if (!Array.isArray(segments)) throw new TypeError("segments must be an array");
  return segments.map((segment, index) => {
    const start = Number(segment.start), end = Number(segment.end);
    const text = String(segment.text ?? segment.originalText ?? "").trim();
    if (!Number.isFinite(start) || !Number.isFinite(end) || start < 0 || end <= start || !text) {
      throw new TypeError("Invalid subtitle segment " + index);
    }
    return (index + 1) + "\n" + formatSrtTimestamp(start) + " --> " + formatSrtTimestamp(end) + "\n" + text;
  }).join("\n\n") + (segments.length ? "\n" : "");
}
