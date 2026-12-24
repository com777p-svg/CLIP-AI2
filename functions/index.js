import { initializeApp, getApps } from "firebase-admin/app";
import { getAuth } from "firebase-admin/auth";
import { getFirestore, FieldValue } from "firebase-admin/firestore";
import { getStorage } from "firebase-admin/storage";
import { defineSecret } from "firebase-functions/params";
import { onRequest } from "firebase-functions/v2/https";
import { analyzeWithProviders, validateAnalysisInput } from "./ai-core.js";
import { normalizeCollectiveFeedback, collectiveBucketUpdate, presentCollectiveGuidance } from "./collective-learning.js";
import { normalizeTrainingUploadRequest, TRAINING_CONSENT_VERSION } from "./training-dataset.js";

if (!getApps().length) initializeApp();
const db = getFirestore();
const OPENAI_API_KEY = defineSecret("OPENAI_API_KEY");
const ANTHROPIC_API_KEY = defineSecret("ANTHROPIC_API_KEY");
const GEMINI_API_KEY = defineSecret("GEMINI_API_KEY");
const UPLOAD_POST_API_KEY = defineSecret("UPLOAD_POST_API_KEY");

const secrets = [OPENAI_API_KEY, ANTHROPIC_API_KEY, GEMINI_API_KEY];
const DAILY_LIMIT = 20;
const json = (res, status, payload) => res.status(status).set("Cache-Control", "no-store").json(payload);

async function consumeDailyQuota(uid) {
  const ref = db.collection("_clipAiUsage").doc(uid);
  const day = new Date().toISOString().slice(0, 10);
  await db.runTransaction(async transaction => {
    const snapshot = await transaction.get(ref);
    const current = snapshot.exists ? snapshot.data() : {};
    const count = current.day === day ? Number(current.count) || 0 : 0;
    if (count >= DAILY_LIMIT) throw new Error("وصلت إلى الحد اليومي لتحليل AI. حاول غدًا.");
    transaction.set(ref, { day, count: count + 1, updatedAt: FieldValue.serverTimestamp() }, { merge: true });
  });
}

export const analyzeVideoWithAI = onRequest({
  region: "us-central1",
  timeoutSeconds: 120,
  memory: "512MiB",
  cors: true,
  secrets
}, async (req, res) => {
  if (req.method === "OPTIONS") return res.status(204).send("");
  if (req.method !== "POST") return json(res, 405, { ok: false, error: "Method not allowed." });

  const authorization = String(req.get("authorization") || "");
  const token = authorization.startsWith("Bearer ") ? authorization.slice(7) : "";
  if (!token) return json(res, 401, { ok: false, error: "سجّل الدخول أولاً لاستخدام AI السحابي." });

  let user;
  try {
    user = await getAuth().verifyIdToken(token, true);
  } catch {
    return json(res, 401, { ok: false, error: "جلسة الدخول غير صالحة. سجّل الدخول مجددًا." });
  }

  let input;
  try {
    const size = Buffer.byteLength(JSON.stringify(req.body || {}), "utf8");
    if (size > 700000) return json(res, 413, { ok: false, error: "حجم بيانات التحليل كبير جدًا." });
    input = validateAnalysisInput(req.body);
  } catch (error) {
    return json(res, 400, { ok: false, error: String(error.message || "بيانات غير صالحة.") });
  }

  try {
    await consumeDailyQuota(user.uid);
  } catch (error) {
    return json(res, 429, { ok: false, error: String(error.message || "تجاوزت الحد اليومي.") });
  }

  const env = {
    ...process.env,
    OPENAI_API_KEY: OPENAI_API_KEY.value(),
    ANTHROPIC_API_KEY: ANTHROPIC_API_KEY.value(),
    GEMINI_API_KEY: GEMINI_API_KEY.value()
  };
  try {
    const result = await analyzeWithProviders(input, { env });
    return json(res, 200, { ok: true, ...result, quota: { dailyLimit: DAILY_LIMIT } });
  } catch (error) {
    return json(res, 502, {
      ok: false,
      error: String(error.message || "تعذر تحليل AI."),
      providerErrors: Array.isArray(error.providerErrors) ? error.providerErrors : []
    });
  }
});


async function verifyRequestUser(req) {
  const authorization = String(req.get("authorization") || "");
  const token = authorization.startsWith("Bearer ") ? authorization.slice(7) : "";
  if (!token) throw new Error("AUTH_REQUIRED");
  return getAuth().verifyIdToken(token, true);
}

async function consumeTrainingUploadQuota(uid, bytes) {
  const ref = db.collection("_clipAiTrainingUsage").doc(uid);
  const day = new Date().toISOString().slice(0, 10);
  await db.runTransaction(async transaction => {
    const snapshot = await transaction.get(ref);
    const current = snapshot.exists ? snapshot.data() : {};
    const uploads = current.day === day ? Number(current.uploads) || 0 : 0;
    const totalBytes = current.day === day ? Number(current.bytes) || 0 : 0;
    if (uploads >= 3 || totalBytes + bytes > 500 * 1024 * 1024) {
      throw new Error("وصلت إلى حد رفع التدريب اليومي: 3 فيديوهات وبإجمالي 500 ميجابايت.");
    }
    transaction.set(ref, { day, uploads: uploads + 1, bytes: totalBytes + bytes, updatedAt: FieldValue.serverTimestamp() }, { merge: true });
  });
}

async function consumeCollectiveQuota(uid) {
  const ref = db.collection("_clipAiCollectiveUsage").doc(uid);
  const day = new Date().toISOString().slice(0, 10);
  await db.runTransaction(async transaction => {
    const snapshot = await transaction.get(ref);
    const current = snapshot.exists ? snapshot.data() : {};
    const count = current.day === day ? Number(current.count) || 0 : 0;
    if (count >= 30) throw new Error("وصلت إلى حد مشاركة الخبرات اليومي.");
    transaction.set(ref, { day, count: count + 1, updatedAt: FieldValue.serverTimestamp() }, { merge: true });
  });
}

export const submitCollectiveEditorialFeedback = onRequest({
  region: "us-central1",
  timeoutSeconds: 30,
  memory: "256MiB",
  cors: true
}, async (req, res) => {
  if (req.method === "OPTIONS") return res.status(204).send("");
  if (req.method !== "POST") return json(res, 405, { ok: false, error: "Method not allowed." });
  let user;
  try {
    user = await verifyRequestUser(req);
  } catch {
    return json(res, 401, { ok: false, error: "سجّل الدخول أولاً لمشاركة الخبرة." });
  }

  let examples;
  try {
    const size = Buffer.byteLength(JSON.stringify(req.body || {}), "utf8");
    if (size > 30000) return json(res, 413, { ok: false, error: "بيانات المشاركة أكبر من الحد المسموح." });
    examples = normalizeCollectiveFeedback(req.body);
  } catch (error) {
    return json(res, 400, { ok: false, error: String(error.message || "بيانات المشاركة غير صالحة.") });
  }

  try {
    await consumeCollectiveQuota(user.uid);
    for (const example of examples) {
      const ref = db.collection("_clipAiCollectiveStats").doc(example.bucket);
      const contributionRef = db.collection("_clipAiCollectiveContributions").doc(user.uid).collection("items").doc();
      await db.runTransaction(async transaction => {
        const snapshot = await transaction.get(ref);
        const next = collectiveBucketUpdate(snapshot.exists ? snapshot.data() : {}, example);
        transaction.set(ref, {
          ...next,
          bucket: example.bucket,
          aspectRatio: example.aspectRatio,
          framing: example.framing,
          qualityBand: example.qualityBand,
          fpsBand: example.fpsBand,
          durationBand: example.durationBand,
          hasMusic: example.hasMusic,
          watermark: example.watermark,
          updatedAt: FieldValue.serverTimestamp()
        });
        transaction.set(contributionRef, { ...example, createdAt: FieldValue.serverTimestamp() });
      });
    }
    return json(res, 200, { ok: true, accepted: examples.length, stored: "aggregate-stats-with-private-withdrawal-receipt" });
  } catch (error) {
    return json(res, 429, { ok: false, error: String(error.message || "تعذر حفظ الخبرة الجماعية.") });
  }
});

export const getCollectiveEditorialGuidance = onRequest({
  region: "us-central1",
  timeoutSeconds: 20,
  memory: "256MiB",
  cors: true
}, async (req, res) => {
  if (req.method === "OPTIONS") return res.status(204).send("");
  if (req.method !== "GET") return json(res, 405, { ok: false, error: "Method not allowed." });
  try {
    await verifyRequestUser(req);
  } catch {
    return json(res, 401, { ok: false, error: "سجّل الدخول أولاً لقراءة الخبرة الجماعية." });
  }
  try {
    const snapshot = await db.collection("_clipAiCollectiveStats").orderBy("total", "desc").limit(30).get();
    const patterns = presentCollectiveGuidance(snapshot.docs.map(doc => ({ id: doc.id, data: doc.data() })));
    return json(res, 200, { ok: true, patterns, learningMode: "aggregated-editorial-patterns" });
  } catch (error) {
    return json(res, 500, { ok: false, error: "تعذر تحميل الخبرة الجماعية." });
  }
});


export const withdrawCollectiveEditorialParticipation = onRequest({
  region: "us-central1",
  timeoutSeconds: 60,
  memory: "256MiB",
  cors: true
}, async (req, res) => {
  if (req.method === "OPTIONS") return res.status(204).send("");
  if (req.method !== "POST") return json(res, 405, { ok: false, error: "Method not allowed." });
  let user;
  try {
    user = await verifyRequestUser(req);
  } catch {
    return json(res, 401, { ok: false, error: "سجّل الدخول أولاً." });
  }
  try {
    const contributionsRef = db.collection("_clipAiCollectiveContributions").doc(user.uid).collection("items");
    const snapshot = await contributionsRef.get();
    const grouped = new Map();
    for (const contribution of snapshot.docs) {
      const item = contribution.data();
      if (!grouped.has(item.bucket)) grouped.set(item.bucket, []);
      grouped.get(item.bucket).push({ ref: contribution.ref, item });
    }
    for (const [bucket, entries] of grouped) {
      const statsRef = db.collection("_clipAiCollectiveStats").doc(bucket);
      await db.runTransaction(async transaction => {
        const statsSnapshot = await transaction.get(statsRef);
        if (!statsSnapshot.exists) return;
        const current = statsSnapshot.data();
        const remove = entries.reduce((sum, entry) => {
          const item = entry.item;
          sum.total += 1;
          sum[item.rating] += 1;
          for (const field of ["averageClipDuration", "brightness", "contrast", "saturation", "musicVolume"]) sum[field + "Sum"] += Number(item[field]) || 0;
          return sum;
        }, { total: 0, strong: 0, average: 0, weak: 0, averageClipDurationSum: 0, brightnessSum: 0, contrastSum: 0, saturationSum: 0, musicVolumeSum: 0 });
        const nextTotal = Math.max(0, (Number(current.total) || 0) - remove.total);
        if (!nextTotal) {
          transaction.delete(statsRef);
          return;
        }
        const next = { ...current, total: nextTotal, updatedAt: FieldValue.serverTimestamp() };
        for (const field of ["strong", "average", "weak"]) next[field] = Math.max(0, (Number(current[field]) || 0) - remove[field]);
        for (const field of ["averageClipDuration", "brightness", "contrast", "saturation", "musicVolume"]) {
          next[field + "Sum"] = Math.max(0, (Number(current[field + "Sum"]) || 0) - remove[field + "Sum"]);
        }
        transaction.set(statsRef, next);
      });
    }
    for (let offset = 0; offset < snapshot.docs.length; offset += 450) {
      const batch = db.batch();
      for (const contribution of snapshot.docs.slice(offset, offset + 450)) batch.delete(contribution.ref);
      await batch.commit();
    }
    return json(res, 200, { ok: true, withdrawn: snapshot.size });
  } catch {
    return json(res, 500, { ok: false, error: "تعذر حذف مساهماتك من التعلم الجماعي." });
  }
});


// General private video intake for the editor (separate from the optional training inbox).
const MAX_EDITOR_VIDEO_BYTES = 500 * 1024 * 1024;
const EDITOR_VIDEO_TYPES = new Set(["video/mp4", "video/webm", "video/quicktime", "video/x-matroska", "video/ogg", "video/3gpp"]);
async function consumeEditorVideoQuota(uid, bytes) {
  const ref = db.collection("_clipAiEditorVideoUsage").doc(uid);
  const day = new Date().toISOString().slice(0, 10);
  await db.runTransaction(async transaction => {
    const snapshot = await transaction.get(ref);
    const current = snapshot.exists ? snapshot.data() : {};
    const count = current.day === day ? Number(current.count) || 0 : 0;
    const totalBytes = current.day === day ? Number(current.bytes) || 0 : 0;
    if (count >= 3 || totalBytes + bytes > 1024 * 1024 * 1024) {
      throw new Error("وصلت إلى حد التخزين اليومي: 3 فيديوهات أو 1 جيجابايت.");
    }
    transaction.set(ref, { day, count: count + 1, bytes: totalBytes + bytes, updatedAt: FieldValue.serverTimestamp() }, { merge: true });
  });
}
export const createEditorVideoUpload = onRequest({
  region: "us-central1", timeoutSeconds: 30, memory: "256MiB", cors: true
}, async (req, res) => {
  if (req.method === "OPTIONS") return res.status(204).send("");
  if (req.method !== "POST") return json(res, 405, { ok: false, error: "Method not allowed." });
  let user;
  try { user = await verifyRequestUser(req); }
  catch { return json(res, 401, { ok: false, error: "سجّل الدخول لحفظ الفيديو في مكتبتك السحابية." }); }
  const sizeBytes = Number(req.body?.sizeBytes);
  const contentType = String(req.body?.contentType || "").toLowerCase();
  const fileName = String(req.body?.fileName || "video").replace(/[^\p{L}\p{N}._ -]/gu, "_").slice(0, 120);
  if (!Number.isSafeInteger(sizeBytes) || sizeBytes < 1 || sizeBytes > MAX_EDITOR_VIDEO_BYTES || !EDITOR_VIDEO_TYPES.has(contentType)) {
    return json(res, 400, { ok: false, error: "صيغة الفيديو غير مدعومة أو تجاوز الحجم 500 ميجابايت." });
  }
  try {
    await consumeEditorVideoQuota(user.uid, sizeBytes);
    const bucket = getStorage().bucket();
    if (!bucket.name) throw new Error("Firebase Storage غير مهيأ لهذا المشروع.");
    const ref = db.collection("_clipAiEditorVideoAssets").doc();
    const extension = ({ "video/mp4": "mp4", "video/webm": "webm", "video/quicktime": "mov", "video/x-matroska": "mkv", "video/ogg": "ogv", "video/3gpp": "3gp" })[contentType];
    const objectPath = "editor-videos/" + user.uid + "/" + ref.id + "/source." + extension;
    const [uploadUrl] = await bucket.file(objectPath).getSignedUrl({
      version: "v4", action: "write", expires: Date.now() + 15 * 60 * 1000, contentType
    });
    await ref.set({
      uid: user.uid, objectPath, fileName, contentType, expectedSizeBytes: sizeBytes,
      status: "awaiting-upload", createdAt: FieldValue.serverTimestamp()
    });
    return json(res, 200, { ok: true, assetId: ref.id, uploadUrl, expiresInSeconds: 900 });
  } catch (error) {
    return json(res, 500, { ok: false, error: String(error.message || "تعذر تجهيز تخزين الفيديو.") });
  }
});
export const confirmEditorVideoUpload = onRequest({
  region: "us-central1", timeoutSeconds: 30, memory: "256MiB", cors: true
}, async (req, res) => {
  if (req.method === "OPTIONS") return res.status(204).send("");
  if (req.method !== "POST") return json(res, 405, { ok: false, error: "Method not allowed." });
  let user;
  try { user = await verifyRequestUser(req); }
  catch { return json(res, 401, { ok: false, error: "سجّل الدخول أولاً." }); }
  const assetId = String(req.body?.assetId || "").trim();
  if (!/^[A-Za-z0-9_-]{10,150}$/.test(assetId)) return json(res, 400, { ok: false, error: "معرّف الفيديو غير صالح." });
  try {
    const ref = db.collection("_clipAiEditorVideoAssets").doc(assetId);
    const snapshot = await ref.get();
    if (!snapshot.exists || snapshot.data().uid !== user.uid) return json(res, 404, { ok: false, error: "لم نعثر على الفيديو." });
    const record = snapshot.data();
    if (record.status === "stored") return json(res, 200, { ok: true, assetId, status: "stored", storagePath: record.objectPath });
    if (record.status !== "awaiting-upload") return json(res, 409, { ok: false, error: "حالة الرفع غير صالحة." });
    const file = getStorage().bucket().file(record.objectPath);
    const [exists] = await file.exists();
    if (!exists) return json(res, 409, { ok: false, error: "لم يصل ملف الفيديو إلى التخزين بعد." });
    const [metadata] = await file.getMetadata();
    const actualSize = Number(metadata.size) || 0;
    if (actualSize !== Number(record.expectedSizeBytes) || actualSize < 1 || actualSize > MAX_EDITOR_VIDEO_BYTES || metadata.contentType !== record.contentType) {
      await file.delete({ ignoreNotFound: true }).catch(() => {});
      await ref.delete();
      return json(res, 400, { ok: false, error: "الملف المرفوع لا يطابق بيانات الطلب؛ حُذف من التخزين." });
    }
    await ref.update({ status: "stored", actualSizeBytes: actualSize, storedAt: FieldValue.serverTimestamp() });
    return json(res, 200, { ok: true, assetId, status: "stored", storagePath: record.objectPath, sizeBytes: actualSize });
  } catch (error) {
    return json(res, 500, { ok: false, error: String(error.message || "تعذر تأكيد تخزين الفيديو.") });
  }
});

// Raw-video training intake is isolated from normal editing and AI-provider requests.
// Uploaded files remain private and pending human review; this endpoint does not train model weights.
export const createTrainingVideoUpload = onRequest({
  region: "us-central1",
  timeoutSeconds: 30,
  memory: "256MiB",
  cors: true
}, async (req, res) => {
  if (req.method === "OPTIONS") return res.status(204).send("");
  if (req.method !== "POST") return json(res, 405, { ok: false, error: "Method not allowed." });
  let user;
  try { user = await verifyRequestUser(req); }
  catch { return json(res, 401, { ok: false, error: "سجّل الدخول أولاً لإرسال فيديو تدريب." }); }

  let input;
  try { input = normalizeTrainingUploadRequest(req.body); }
  catch (error) { return json(res, 400, { ok: false, error: String(error.message || "بيانات التدريب غير صالحة.") }); }

  try {
    await consumeTrainingUploadQuota(user.uid, input.sizeBytes);
    const bucket = getStorage().bucket();
    if (!bucket.name) throw new Error("لم يتم إعداد Firebase Storage لهذا المشروع.");
    const ref = db.collection("_clipAiTrainingUploads").doc();
    const extension = input.contentType === "video/mp4" ? "mp4" : input.contentType === "video/webm" ? "webm" : "mov";
    const objectPath = "training-inbox/" + user.uid + "/" + ref.id + "/source." + extension;
    const file = bucket.file(objectPath);
    const [uploadUrl] = await file.getSignedUrl({
      version: "v4",
      action: "write",
      expires: Date.now() + 15 * 60 * 1000,
      contentType: input.contentType
    });
    await ref.set({
      uid: user.uid,
      objectPath,
      contentType: input.contentType,
      expectedSizeBytes: input.sizeBytes,
      consentVersion: TRAINING_CONSENT_VERSION,
      rightsConfirmed: true,
      consentedAt: FieldValue.serverTimestamp(),
      status: "awaiting-upload",
      reviewStatus: "pending-human-review",
      createdAt: FieldValue.serverTimestamp(),
    });
    return json(res, 200, { ok: true, uploadId: ref.id, uploadUrl, objectPath, expiresInSeconds: 900 });
  } catch (error) {
    return json(res, 500, { ok: false, error: String(error.message || "تعذر تجهيز رفع فيديو التدريب. تأكد من إعداد Firebase Storage.") });
  }
});

export const confirmTrainingVideoUpload = onRequest({
  region: "us-central1",
  timeoutSeconds: 30,
  memory: "256MiB",
  cors: true
}, async (req, res) => {
  if (req.method === "OPTIONS") return res.status(204).send("");
  if (req.method !== "POST") return json(res, 405, { ok: false, error: "Method not allowed." });
  let user;
  try { user = await verifyRequestUser(req); }
  catch { return json(res, 401, { ok: false, error: "سجّل الدخول أولاً." }); }
  const uploadId = String(req.body?.uploadId || "").trim();
  if (!/^[A-Za-z0-9_-]{10,150}$/.test(uploadId)) return json(res, 400, { ok: false, error: "رقم الرفع غير صالح." });
  try {
    const ref = db.collection("_clipAiTrainingUploads").doc(uploadId);
    const snapshot = await ref.get();
    if (!snapshot.exists || snapshot.data().uid !== user.uid) return json(res, 404, { ok: false, error: "لم نعثر على طلب الرفع." });
    const record = snapshot.data();
    if (record.status === "uploaded") return json(res, 200, { ok: true, status: record.reviewStatus });
    if (record.status !== "awaiting-upload") return json(res, 409, { ok: false, error: "حالة الرفع لا تسمح بالتأكيد." });
    const file = getStorage().bucket().file(record.objectPath);
    const [exists] = await file.exists();
    if (!exists) return json(res, 409, { ok: false, error: "لم يصل الفيديو إلى التخزين بعد." });
    const [metadata] = await file.getMetadata();
    const actualSize = Number(metadata.size) || 0;
    if (actualSize !== Number(record.expectedSizeBytes) || actualSize > 250 * 1024 * 1024 || metadata.contentType !== record.contentType) {
      await file.delete({ ignoreNotFound: true }).catch(() => {});
      await ref.delete();
      return json(res, 400, { ok: false, error: "حجم أو نوع الملف المرفوع لا يطابق الطلب؛ حُذف الملف." });
    }
    await ref.update({ status: "uploaded", uploadedAt: FieldValue.serverTimestamp(), actualSizeBytes: actualSize });
    return json(res, 200, { ok: true, uploadId, status: "pending-human-review", message: "وصل الفيديو إلى مساحة التدريب الخاصة وينتظر المراجعة؛ لم يبدأ تدريب النموذج بعد." });
  } catch (error) {
    return json(res, 500, { ok: false, error: String(error.message || "تعذر تأكيد رفع الفيديو.") });
  }
});

export const withdrawTrainingVideo = onRequest({
  region: "us-central1",
  timeoutSeconds: 60,
  memory: "256MiB",
  cors: true
}, async (req, res) => {
  if (req.method === "OPTIONS") return res.status(204).send("");
  if (req.method !== "POST") return json(res, 405, { ok: false, error: "Method not allowed." });
  let user;
  try { user = await verifyRequestUser(req); }
  catch { return json(res, 401, { ok: false, error: "سجّل الدخول أولاً." }); }
  const uploadId = String(req.body?.uploadId || "").trim();
  if (!/^[A-Za-z0-9_-]{10,150}$/.test(uploadId)) return json(res, 400, { ok: false, error: "رقم الرفع غير صالح." });
  try {
    const ref = db.collection("_clipAiTrainingUploads").doc(uploadId);
    const snapshot = await ref.get();
    if (!snapshot.exists || snapshot.data().uid !== user.uid) return json(res, 404, { ok: false, error: "لم نعثر على فيديو التدريب." });
    const record = snapshot.data();
    if (record.objectPath) await getStorage().bucket().file(record.objectPath).delete({ ignoreNotFound: true });
    await ref.delete();
    return json(res, 200, { ok: true, withdrawn: true });
  } catch (error) {
    return json(res, 500, { ok: false, error: String(error.message || "تعذر حذف فيديو التدريب.") });
  }
});


// Upload-Post publishing uses a server-only API key. The browser never receives it.
const PUBLISH_PLATFORMS = new Set(["tiktok", "instagram", "facebook", "youtube", "linkedin", "x", "threads", "bluesky", "pinterest"]);
export const createSocialPublishUpload = onRequest({
  region: "us-central1",
  timeoutSeconds: 30,
  memory: "256MiB",
  cors: true
}, async (req, res) => {
  if (req.method === "OPTIONS") return res.status(204).send("");
  if (req.method !== "POST") return json(res, 405, { ok: false, error: "Method not allowed." });
  let user;
  try { user = await verifyRequestUser(req); }
  catch { return json(res, 401, { ok: false, error: "سجّل الدخول أولاً للنشر." }); }
  const sizeBytes = Number(req.body?.sizeBytes);
  if (!Number.isSafeInteger(sizeBytes) || sizeBytes < 1 || sizeBytes > 250 * 1024 * 1024 || req.body?.contentType !== "video/mp4") {
    return json(res, 400, { ok: false, error: "ملف النشر يجب أن يكون MP4 وألا يتجاوز 250 ميجابايت." });
  }
  try {
    const bucket = getStorage().bucket();
    const ref = db.collection("_clipAiPublishUploads").doc();
    const objectPath = "publish-queue/" + user.uid + "/" + ref.id + "/export.mp4";
    const [uploadUrl] = await bucket.file(objectPath).getSignedUrl({
      version: "v4", action: "write", expires: Date.now() + 15 * 60 * 1000, contentType: "video/mp4"
    });
    await ref.set({ uid: user.uid, objectPath, expectedSizeBytes: sizeBytes, status: "awaiting-upload", createdAt: FieldValue.serverTimestamp() });
    return json(res, 200, { ok: true, uploadId: ref.id, uploadUrl });
  } catch (error) {
    return json(res, 500, { ok: false, error: String(error.message || "تعذر تجهيز ملف النشر.") });
  }
});

export const publishVideoViaUploadPost = onRequest({
  region: "us-central1",
  timeoutSeconds: 120,
  memory: "512MiB",
  cors: true,
  secrets: [UPLOAD_POST_API_KEY]
}, async (req, res) => {
  if (req.method === "OPTIONS") return res.status(204).send("");
  if (req.method !== "POST") return json(res, 405, { ok: false, error: "Method not allowed." });
  let user;
  try { user = await verifyRequestUser(req); }
  catch { return json(res, 401, { ok: false, error: "سجّل الدخول أولاً للنشر." }); }
  const uploadId = String(req.body?.uploadId || "").trim();
  const title = String(req.body?.title || "").trim().slice(0, 2000);
  const platforms = Array.isArray(req.body?.platforms) ? [...new Set(req.body.platforms.map(value => String(value).toLowerCase()))] : [];
  if (!/^[A-Za-z0-9_-]{10,150}$/.test(uploadId) || !title || !platforms.length || platforms.length > 8 || platforms.some(platform => !PUBLISH_PLATFORMS.has(platform))) {
    return json(res, 400, { ok: false, error: "بيانات النشر أو المنصات غير صالحة." });
  }
  const apiKey = UPLOAD_POST_API_KEY.value();
  if (!apiKey) return json(res, 503, { ok: false, error: "لم يُضف مفتاح Upload-Post إلى أسرار Firebase بعد." });
  try {
    const ref = db.collection("_clipAiPublishUploads").doc(uploadId);
    const snapshot = await ref.get();
    if (!snapshot.exists || snapshot.data().uid !== user.uid) return json(res, 404, { ok: false, error: "لم نعثر على ملف النشر." });
    const record = snapshot.data();
    if (record.status !== "awaiting-upload") return json(res, 409, { ok: false, error: "تم استخدام ملف النشر أو أن حالته غير صالحة." });
    const file = getStorage().bucket().file(record.objectPath);
    const [exists] = await file.exists();
    if (!exists) return json(res, 409, { ok: false, error: "لم يصل ملف MP4 إلى التخزين بعد." });
    const [metadata] = await file.getMetadata();
    if (Number(metadata.size) !== Number(record.expectedSizeBytes) || metadata.contentType !== "video/mp4") {
      await file.delete({ ignoreNotFound: true }).catch(() => {});
      await ref.delete();
      return json(res, 400, { ok: false, error: "الملف المرفوع لا يطابق ملف التصدير المتوقع." });
    }
    const [videoUrl] = await file.getSignedUrl({ version: "v4", action: "read", expires: Date.now() + 24 * 60 * 60 * 1000 });
    const form = new FormData();
    form.set("video", videoUrl);
    form.set("title", title);
    form.set("user", "default");
    form.set("async_upload", "true");
    for (const platform of platforms) form.append("platform[]", platform);
    const response = await fetch("https://api.upload-post.com/api/upload", {
      method: "POST",
      headers: { Authorization: "Apikey " + apiKey },
      body: form
    });
    const payload = await response.json().catch(() => ({}));
    if (!response.ok) {
      await ref.update({ status: "upload-post-failed", error: String(payload.message || payload.error || response.status).slice(0, 500), updatedAt: FieldValue.serverTimestamp() });
      return json(res, 502, { ok: false, error: String(payload.message || payload.error || "رفض Upload-Post عملية النشر.") });
    }
    await ref.update({ status: "submitted-to-upload-post", requestId: payload.request_id || payload.requestId || null, platforms, title, submittedAt: FieldValue.serverTimestamp() });
    return json(res, 200, { ok: true, requestId: payload.request_id || payload.requestId || null, result: payload, message: "استلم Upload-Post طلب النشر. تحقق من نتيجة كل منصة قبل اعتبار النشر مكتملًا." });
  } catch (error) {
    return json(res, 502, { ok: false, error: String(error.message || "تعذر إرسال الفيديو إلى Upload-Post.") });
  }
});


export const getUploadPostPublishStatus = onRequest({
  region: "us-central1",
  timeoutSeconds: 30,
  memory: "256MiB",
  cors: true,
  secrets: [UPLOAD_POST_API_KEY]
}, async (req, res) => {
  if (req.method === "OPTIONS") return res.status(204).send("");
  if (req.method !== "POST") return json(res, 405, { ok: false, error: "Method not allowed." });
  let user;
  try { user = await verifyRequestUser(req); }
  catch { return json(res, 401, { ok: false, error: "سجّل الدخول أولاً." }); }
  const requestId = String(req.body?.requestId || "").trim();
  if (!requestId || requestId.length > 200) return json(res, 400, { ok: false, error: "رقم طلب النشر غير صالح." });
  const apiKey = UPLOAD_POST_API_KEY.value();
  if (!apiKey) return json(res, 503, { ok: false, error: "مفتاح Upload-Post غير مضبوط." });
  try {
    const matches = await db.collection("_clipAiPublishUploads").where("uid", "==", user.uid).where("requestId", "==", requestId).limit(1).get();
    if (matches.empty) return json(res, 404, { ok: false, error: "طلب النشر غير موجود في حسابك." });
    const response = await fetch("https://api.upload-post.com/api/uploadposts/status?request_id=" + encodeURIComponent(requestId), {
      headers: { Authorization: "Apikey " + apiKey }
    });
    const payload = await response.json().catch(() => ({}));
    if (!response.ok) return json(res, 502, { ok: false, error: String(payload.message || payload.error || "تعذر قراءة حالة Upload-Post.") });
    await matches.docs[0].ref.update({ lastStatusCheckAt: FieldValue.serverTimestamp(), latestPlatformStatus: payload });
    return json(res, 200, { ok: true, status: payload });
  } catch (error) {
    return json(res, 502, { ok: false, error: String(error.message || "تعذر التحقق من حالة النشر.") });
  }
});
