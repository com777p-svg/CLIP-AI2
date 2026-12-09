const clean = value => String(value ?? "").trim();

export const TRAINING_CONSENT_VERSION = "2026-12-09-training-v1";
export const MAX_TRAINING_VIDEO_BYTES = 250 * 1024 * 1024;
const ALLOWED_TYPES = new Set(["video/mp4", "video/webm", "video/quicktime"]);

export function normalizeTrainingUploadRequest(body = {}) {
  if (body.trainingConsent !== true || body.consentVersion !== TRAINING_CONSENT_VERSION) {
    throw new Error("الموافقة الصريحة والمحدّثة على استخدام الفيديو للتدريب مطلوبة.");
  }
  if (body.rightsConfirmed !== true) {
    throw new Error("يجب تأكيد امتلاكك حقوق الفيديو أو إذن أصحاب الحقوق والأشخاص الظاهرين فيه.");
  }
  const contentType = clean(body.contentType).toLowerCase();
  if (!ALLOWED_TYPES.has(contentType)) throw new Error("نوع الفيديو غير مدعوم. استخدم MP4 أو WebM أو MOV.");
  const sizeBytes = Number(body.sizeBytes);
  if (!Number.isSafeInteger(sizeBytes) || sizeBytes < 1 || sizeBytes > MAX_TRAINING_VIDEO_BYTES) {
    throw new Error("حجم الفيديو يجب أن يكون أكبر من صفر وألا يتجاوز 250 ميجابايت.");
  }
  return { contentType, sizeBytes };
}
