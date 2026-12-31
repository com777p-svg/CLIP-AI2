import { isDirectMediaUrl } from "./direct-media-import.js";

const PLATFORMS = [
  { name: "YouTube", hosts: ["youtube.com", "youtu.be", "youtube-nocookie.com"] },
  { name: "TikTok", hosts: ["tiktok.com"] },
  { name: "Instagram", hosts: ["instagram.com"] },
  { name: "Facebook", hosts: ["facebook.com", "fb.watch"] },
  { name: "X", hosts: ["x.com", "twitter.com"] },
  { name: "Twitch", hosts: ["twitch.tv"] },
  { name: "Vimeo", hosts: ["vimeo.com"] },
  { name: "Reddit", hosts: ["reddit.com", "redd.it"] },
  { name: "Kick", hosts: ["kick.com"] },
  { name: "Rumble", hosts: ["rumble.com"] },
  { name: "Streamable", hosts: ["streamable.com"] }
];

function matchesHost(host, domains) {
  return domains.some(domain => host === domain || host.endsWith("." + domain));
}

function isPrivateHost(host) {
  const value = host.toLowerCase().replace(/^\[|\]$/g, "").replace(/\.$/, "");
  if (value === "localhost" || value.endsWith(".localhost") || value.endsWith(".local") || value.endsWith(".internal")) return true;
  if (/^\d{1,3}(\.\d{1,3}){3}$/.test(value)) {
    const parts = value.split(".").map(Number);
    return parts.some(part => part > 255) || parts[0] === 0 || parts[0] === 10 ||
      parts[0] === 127 || parts[0] >= 224 ||
      (parts[0] === 169 && parts[1] === 254) ||
      (parts[0] === 172 && parts[1] >= 16 && parts[1] <= 31) ||
      (parts[0] === 192 && parts[1] === 168);
  }
  return value.includes(":") || !value.includes(".");
}

/**
 * CLIP AI imports local files and public direct media files only.
 * Social-page URLs are identified locally; the app does not proxy or scrape them.
 */
export function getVideoUrlImportGuidance(raw) {
  let url;
  try {
    url = new URL(String(raw || "").trim());
  } catch {
    return { valid: false, directMedia: false, kind: "invalid", message: "صيغة الرابط غير صحيحة. ألصق رابط HTTPS صالحًا." };
  }

  if (url.protocol !== "https:" || url.username || url.password || url.port || isPrivateHost(url.hostname)) {
    return { valid: false, directMedia: false, kind: "invalid", message: "نقبل روابط HTTPS العامة فقط، دون بيانات دخول أو منافذ مخصصة." };
  }

  if (isDirectMediaUrl(url.href)) {
    return { valid: true, directMedia: true, kind: "direct-media", message: "هذا رابط ملف فيديو مباشر. سيُجلب إلى ذاكرة المتصفح ثم يُضاف إلى المحرر." };
  }

  const host = url.hostname.toLowerCase().replace(/\.$/, "");
  const platform = PLATFORMS.find(item => matchesHost(host, item.hosts))?.name || null;
  const source = platform ? "رابط صفحة " + platform : "رابط صفحة ويب";
  return {
    valid: true,
    directMedia: false,
    kind: platform ? "platform-page" : "web-page",
    platform,
    message: source + " ليس رابط ملف فيديو مباشرًا، لذلك لا يمكن استيراده إلى الخط الزمني من هذه الصفحة. إذا كان الفيديو لك أو لديك إذن باستخدامه، نزّل نسخته عبر أدوات المنصة الرسمية ثم اختر الملف من جهازك. لم يُرسل الرابط أو الفيديو إلى خادم CLIP AI."
  };
}
