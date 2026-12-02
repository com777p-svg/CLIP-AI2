const VIDEO_EXTENSIONS = new Set(["mp4", "webm", "mov", "m4v", "ogv", "ogg", "avi", "mkv", "3gp", "mpeg", "mpg"]);
export const MAX_DIRECT_IMPORT_BYTES = 500 * 1024 * 1024;

function isPrivateOrLocalHost(hostname) {
  const host = hostname.toLowerCase().replace(/^\\[|\\]$/g, "").replace(/\\.$/, "");
  if (host === "localhost" || host.endsWith(".localhost") || host.endsWith(".local") || host.endsWith(".internal")) return true;
  if (/^\\d{1,3}(\\.\\d{1,3}){3}$/.test(host)) {
    const parts = host.split(".").map(Number);
    if (parts.some(part => part > 255)) return true;
    return parts[0] === 0 || parts[0] === 10 || parts[0] === 127 || parts[0] >= 224 ||
      (parts[0] === 169 && parts[1] === 254) ||
      (parts[0] === 172 && parts[1] >= 16 && parts[1] <= 31) ||
      (parts[0] === 192 && parts[1] === 168);
  }
  return host.includes(":") || !host.includes(".");
}

export function isDirectMediaUrl(value) {
  try {
    const url = new URL(value);
    return url.protocol === "https:" && !url.username && !url.password && !url.port &&
      !isPrivateOrLocalHost(url.hostname) && VIDEO_EXTENSIONS.has(url.pathname.split(".").pop().toLowerCase());
  } catch {
    return false;
  }
}

/** Fetch a public direct-media URL in the browser; the source must permit CORS. */
export async function fetchDirectMediaFile(value, { fetchImpl = fetch, maxBytes = MAX_DIRECT_IMPORT_BYTES } = {}) {
  let url;
  try { url = new URL(value); } catch { throw new Error("صيغة رابط الفيديو غير صحيحة."); }
  if (!isDirectMediaUrl(value)) throw new Error("هذا ليس رابط ملف فيديو HTTPS عامًا مباشرًا.");
  const response = await fetchImpl(url.href, { method: "GET", mode: "cors", credentials: "omit", redirect: "follow" });
  if (!response.ok) throw new Error("رفض مصدر الفيديو الطلب (HTTP " + response.status + ").");
  if (response.url) {
    const finalUrl = new URL(response.url);
    if (finalUrl.protocol !== "https:" || isPrivateOrLocalHost(finalUrl.hostname)) throw new Error("أعاد المصدر توجيه الرابط إلى عنوان غير عام؛ أوقفنا الاستيراد.");
  }
  const type = (response.headers.get("content-type") || "").split(";")[0].trim().toLowerCase();
  if (type && !type.startsWith("video/") && type !== "application/octet-stream") {
    throw new Error("الرابط لا يعيد ملف فيديو؛ يبدو أنه يعيد صفحة ويب أو نوع ملف آخر.");
  }
  const declaredSize = Number(response.headers.get("content-length") || 0);
  if (declaredSize > maxBytes) throw new Error("حجم الفيديو أكبر من الحد الحالي للاستيراد المباشر (500 MB).");
  let blob;
  if (response.body?.getReader) {
    const reader = response.body.getReader();
    const chunks = [];
    let total = 0;
    try {
      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        total += value.byteLength;
        if (total > maxBytes) {
          await reader.cancel();
          throw new Error("حجم الفيديو أكبر من الحد الحالي للاستيراد المباشر (500 MB).");
        }
        chunks.push(value);
      }
    } finally {
      reader.releaseLock?.();
    }
    blob = new Blob(chunks, { type: type || "video/mp4" });
  } else {
    blob = await response.blob();
  }
  if (!blob.size) throw new Error("ملف الفيديو فارغ.");
  if (blob.size > maxBytes) throw new Error("حجم الفيديو أكبر من الحد الحالي للاستيراد المباشر (500 MB).");
  const rawName = new URL(response.url || url.href).pathname.split("/").pop() || "video.mp4";
  let decodedName = rawName;
  try { decodedName = decodeURIComponent(rawName); } catch { /* Keep the encoded filename if malformed. */ }
  const name = decodedName.replace(/[^\\p{L}\\p{N}._-]+/gu, "_");
  return new File([blob], name, { type: type.startsWith("video/") ? type : "video/mp4", lastModified: Date.now() });
}
