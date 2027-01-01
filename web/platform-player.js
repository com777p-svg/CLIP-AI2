const YOUTUBE_HOSTS = new Set(["youtube.com", "www.youtube.com", "m.youtube.com", "youtu.be", "www.youtube-nocookie.com"]);
const VIMEO_HOSTS = new Set(["vimeo.com", "www.vimeo.com", "player.vimeo.com"]);

export function resolvePlatformPlayer(raw) {
  let url;
  try { url = new URL(String(raw || "").trim()); } catch { return null; }
  if (url.protocol !== "https:" || url.username || url.password || url.port) return null;
  const host = url.hostname.toLowerCase();
  if (YOUTUBE_HOSTS.has(host)) {
    let id = "";
    if (host === "youtu.be") id = url.pathname.split("/").filter(Boolean)[0] || "";
    else if (url.pathname === "/watch") id = url.searchParams.get("v") || "";
    else {
      const match = url.pathname.match(/^\/(?:shorts|embed|live)\/([A-Za-z0-9_-]{6,20})/);
      id = match?.[1] || "";
    }
    if (!/^[A-Za-z0-9_-]{6,20}$/.test(id)) return null;
    return { platform: "YouTube", id, embedUrl: "https://www.youtube-nocookie.com/embed/" + id, mode: "official-embed" };
  }
  if (VIMEO_HOSTS.has(host)) {
    const id = url.pathname.split("/").filter(Boolean).find(part => /^\d{5,15}$/.test(part));
    if (!id) return null;
    return { platform: "Vimeo", id, embedUrl: "https://player.vimeo.com/video/" + id, mode: "official-embed" };
  }
  return null;
}

export function createPlatformPlayerFrame(player, doc = document) {
  if (!player || player.mode !== "official-embed") throw new Error("رابط المشاهدة غير مدعوم.");
  const frame = doc.createElement("iframe");
  frame.title = "مشغل " + player.platform;
  frame.src = player.embedUrl;
  frame.allow = "accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; web-share";
  frame.allowFullscreen = true;
  frame.referrerPolicy = "strict-origin-when-cross-origin";
  frame.loading = "eager";
  frame.className = "platform-preview-frame";
  return frame;
}
