import { initializeApp, getApps } from "firebase-admin/app";
import { getAuth } from "firebase-admin/auth";
import { getFirestore, FieldValue } from "firebase-admin/firestore";
import { defineSecret } from "firebase-functions/params";
import { onRequest } from "firebase-functions/v2/https";
import { analyzeWithProviders, validateAnalysisInput } from "./ai-core.js";
import { normalizeCollectiveFeedback, collectiveBucketUpdate, presentCollectiveGuidance } from "./collective-learning.js";

if (!getApps().length) initializeApp();
const db = getFirestore();
const OPENAI_API_KEY = defineSecret("OPENAI_API_KEY");
const ANTHROPIC_API_KEY = defineSecret("ANTHROPIC_API_KEY");
const GEMINI_API_KEY = defineSecret("GEMINI_API_KEY");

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
