const PRESETS = Object.freeze({
  "vertical-short": Object.freeze({
    aspect: "9:16",
    quality: "720",
    fps: "30",
    label: "TikTok · Instagram Reels · YouTube Shorts · Facebook Reels"
  }),
  "youtube-landscape": Object.freeze({
    aspect: "16:9",
    quality: "720",
    fps: "30",
    label: "YouTube video"
  }),
  "square-feed": Object.freeze({
    aspect: "1:1",
    quality: "720",
    fps: "30",
    label: "Instagram · Facebook feed"
  })
});

export function getPlatformExportPreset(name) {
  const preset = PRESETS[String(name || "")];
  return preset ? { ...preset } : null;
}

export function listPlatformExportPresets() {
  return Object.entries(PRESETS).map(([id, preset]) => ({ id, ...preset }));
}
