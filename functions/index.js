import { initializeApp, getApps } from "firebase-admin/app";
import { getAuth } from "firebase-admin/auth";
import { getFirestore, FieldValue } from "firebase-admin/firestore";
import { defineSecret } from "firebase-functions/params";
import { onRequest } from "firebase-functions/v2/https";
import { analyzeWithProviders, validateAnalysisInput } from "./ai-core.js";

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
