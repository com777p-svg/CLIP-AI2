import { initializeApp, getApps } from 'firebase/app';
import { createUserWithEmailAndPassword, getAuth, GoogleAuthProvider, signInWithEmailAndPassword, signInWithPopup, signOut } from 'firebase/auth';
import { doc, getDoc, getFirestore, serverTimestamp, setDoc } from 'firebase/firestore';

const env = import.meta.env || {};
const firebaseConfig = {
  apiKey: env.VITE_FIREBASE_API_KEY || '',
  authDomain: env.VITE_FIREBASE_AUTH_DOMAIN || '',
  projectId: env.VITE_FIREBASE_PROJECT_ID || '',
  appId: env.VITE_FIREBASE_APP_ID || '',
  storageBucket: env.VITE_FIREBASE_STORAGE_BUCKET || '',
  messagingSenderId: env.VITE_FIREBASE_MESSAGING_SENDER_ID || ''
};
const requiredConfig = ['apiKey', 'authDomain', 'projectId', 'appId'];
const missingConfig = requiredConfig.filter(key => !firebaseConfig[key]);
const configured = missingConfig.length === 0;

let auth = null;
let db = null;
if (configured) {
  const app = getApps().find(item => item.name === 'clip-ai') || initializeApp(firebaseConfig, 'clip-ai');
  auth = getAuth(app);
  db = getFirestore(app);
}

function requireFirebase() {
  if (!configured) {
    throw new Error('Firebase غير مربوط بعد. أضف إعدادات مشروع Firebase إلى متغيرات VITE_FIREBASE_* ثم أعد البناء.');
  }
}

export function controlHealth() {
  return {
    ok: true,
    configured,
    provider: 'Firebase',
    auth: configured ? 'Firebase Authentication' : 'not configured',
    database: configured ? 'Cloud Firestore' : 'not configured',
    wallet: 'server-managed; browser writes disabled',
    missingConfig
  };
}

export async function controlSignUp(email, password) {
  requireFirebase();
  const credential = await createUserWithEmailAndPassword(auth, email, password);
  await setDoc(doc(db, 'users', credential.user.uid), {
    email: credential.user.email || email,
    createdAt: serverTimestamp()
  });
  return { user: credential.user, confirmation_required: false };
}

export async function controlSignIn(email, password) {
  requireFirebase();
  const credential = await signInWithEmailAndPassword(auth, email, password);
  return { user: credential.user, confirmation_required: false };
}

export async function controlSignInWithGoogle() {
  requireFirebase();
  const provider = new GoogleAuthProvider();
  provider.setCustomParameters({ prompt: 'select_account' });
  let credential;
  try {
    credential = await signInWithPopup(auth, provider);
  } catch (error) {
    if (error?.code === 'auth/unauthorized-domain') {
      const host = typeof window !== 'undefined' ? window.location.hostname : 'unknown';
      const diagnostic = new Error(
        'Firebase رفض نطاق الموقع الحالي: ' + host +
        '. authDomain=' + firebaseConfig.authDomain +
        ' · projectId=' + firebaseConfig.projectId +
        '. إذا كان النطاق مضافًا بالفعل، فيجب فحص قيود مفتاح Web API في Google Cloud والتأكد من السماح بـ Firebase Authentication API.'
      );
      diagnostic.code = error.code;
      diagnostic.cause = error;
      throw diagnostic;
    }
    throw error;
  }
  const profileRef = doc(db, 'users', credential.user.uid);
  const profile = await getDoc(profileRef);
  if (!profile.exists()) {
    await setDoc(profileRef, {
      email: credential.user.email || '',
      createdAt: serverTimestamp()
    });
  }
  return { user: credential.user, confirmation_required: false };
}

export async function controlGetMe() {
  requireFirebase();
  const user = auth.currentUser;
  if (!user) throw new Error('سجّل الدخول أولاً.');
  const profile = await getDoc(doc(db, 'users', user.uid));
  const walletSnapshot = await getDoc(doc(db, 'users', user.uid, 'private', 'wallet'));
  const data = walletSnapshot.exists() ? walletSnapshot.data() : null;
  const wallet = data && Number.isFinite(data.yellow) && Number.isFinite(data.blue)
    ? { yellow: data.yellow, blue: data.blue, initialized: true }
    : null;
  return {
    user: { uid: user.uid, email: user.email || '' },
    profileExists: profile.exists(),
    wallet
  };
}

export async function controlSignOut() {
  requireFirebase();
  await signOut(auth);
}

export async function controlAnalyzeWithAI(segments, scenes = [], frames = [], localMoments = [], editorialExamples = [], collectiveGuidance = []) {
  requireFirebase();
  const user = auth.currentUser;
  if (!user) throw new Error('سجّل الدخول أولاً لاستخدام تحليل AI السحابي.');
  const configuredEndpoint = String(env.VITE_CLIPAI_AI_API_URL || '').trim();
  const endpoint = configuredEndpoint || '/.netlify/functions/ai-provider-api';
  const token = await user.getIdToken();
  const response = await fetch(endpoint, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + token },
    body: JSON.stringify({ segments, scenes, frames, localMoments, editorialExamples, collectiveGuidance })
  });
  const payload = await response.json().catch(() => ({}));
  if (!response.ok || !payload.ok) throw new Error(payload.error || 'تعذر تحليل الفيديو باستخدام AI.');
  return payload;
}


export async function controlSubmitCollectiveEditorialFeedback(examples) {
  requireFirebase();
  const user = auth.currentUser;
  if (!user) throw new Error('سجّل الدخول أولاً لمشاركة خبرة المونتاج.');
  const token = await user.getIdToken();
  const endpoint = 'https://us-central1-' + firebaseConfig.projectId + '.cloudfunctions.net/submitCollectiveEditorialFeedback';
  const response = await fetch(endpoint, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + token },
    body: JSON.stringify({ consent: true, examples })
  });
  const payload = await response.json().catch(() => ({}));
  if (!response.ok || !payload.ok) throw new Error(payload.error || 'تعذر إرسال خبرة المونتاج الجماعية.');
  return payload;
}

export async function controlGetCollectiveEditorialGuidance() {
  requireFirebase();
  const user = auth.currentUser;
  if (!user) throw new Error('سجّل الدخول أولاً لقراءة الخبرة الجماعية.');
  const token = await user.getIdToken();
  const endpoint = 'https://us-central1-' + firebaseConfig.projectId + '.cloudfunctions.net/getCollectiveEditorialGuidance';
  const response = await fetch(endpoint, { headers: { Authorization: 'Bearer ' + token } });
  const payload = await response.json().catch(() => ({}));
  if (!response.ok || !payload.ok) throw new Error(payload.error || 'تعذر تحميل الخبرة الجماعية.');
  return payload.patterns || [];
}


export async function controlWithdrawCollectiveEditorialParticipation() {
  requireFirebase();
  const user = auth.currentUser;
  if (!user) throw new Error('سجّل الدخول أولاً لإيقاف المشاركة وحذف مساهماتك.');
  const token = await user.getIdToken();
  const endpoint = 'https://us-central1-' + firebaseConfig.projectId + '.cloudfunctions.net/withdrawCollectiveEditorialParticipation';
  const response = await fetch(endpoint, {
    method: 'POST',
    headers: { Authorization: 'Bearer ' + token }
  });
  const payload = await response.json().catch(() => ({}));
  if (!response.ok || !payload.ok) throw new Error(payload.error || 'تعذر حذف مساهماتك الجماعية.');
  return payload;
}


const TRAINING_CONSENT_VERSION = '2026-12-09-training-v1';
async function trainingRequest(endpointName, body) {
  requireFirebase();
  const user = auth.currentUser;
  if (!user) throw new Error('سجّل الدخول أولاً لإدارة فيديوهات التدريب.');
  const token = await user.getIdToken();
  const endpoint = 'https://us-central1-' + firebaseConfig.projectId + '.cloudfunctions.net/' + endpointName;
  const response = await fetch(endpoint, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + token },
    body: JSON.stringify(body || {})
  });
  const payload = await response.json().catch(() => ({}));
  if (!response.ok || !payload.ok) throw new Error(payload.error || 'تعذر تنفيذ طلب فيديو التدريب.');
  return payload;
}

export async function controlSubmitTrainingVideo(file) {
  if (!(file instanceof File)) throw new Error('اختر فيديو صالحًا أولاً.');
  const request = await trainingRequest('createTrainingVideoUpload', {
    trainingConsent: true,
    consentVersion: TRAINING_CONSENT_VERSION,
    rightsConfirmed: true,
    contentType: file.type,
    sizeBytes: file.size
  });
  const upload = await fetch(request.uploadUrl, {
    method: 'PUT',
    headers: { 'Content-Type': file.type },
    body: file
  });
  if (!upload.ok) throw new Error('تعذر رفع الفيديو إلى مساحة التدريب الخاصة.');
  return trainingRequest('confirmTrainingVideoUpload', { uploadId: request.uploadId });
}

export async function controlStoreEditorVideo(file) {
  requireFirebase();
  const user = auth.currentUser;
  if (!user) throw new Error("سجّل الدخول لحفظ الفيديو في مكتبتك السحابية.");
  if (!(file instanceof File) || !String(file.type || "").startsWith("video/") || file.size < 1 || file.size > 500 * 1024 * 1024) {
    throw new Error("اختر فيديو صالحًا لا يتجاوز 500 ميجابايت.");
  }
  const token = await user.getIdToken();
  const base = "https://us-central1-" + firebaseConfig.projectId + ".cloudfunctions.net/";
  const headers = { "Content-Type": "application/json", Authorization: "Bearer " + token };
  const created = await fetch(base + "createEditorVideoUpload", {
    method: "POST", headers,
    body: JSON.stringify({ sizeBytes: file.size, contentType: file.type, fileName: file.name })
  });
  const request = await created.json().catch(() => ({}));
  if (!created.ok || !request.ok) throw new Error(request.error || "تعذر تجهيز مساحة الفيديو.");
  const uploaded = await fetch(request.uploadUrl, {
    method: "PUT", headers: { "Content-Type": file.type }, body: file
  });
  if (!uploaded.ok) throw new Error("تعذر رفع الفيديو إلى التخزين السحابي.");
  const confirmed = await fetch(base + "confirmEditorVideoUpload", {
    method: "POST", headers, body: JSON.stringify({ assetId: request.assetId })
  });
  const result = await confirmed.json().catch(() => ({}));
  if (!confirmed.ok || !result.ok || result.status !== "stored") throw new Error(result.error || "لم يتم تأكيد حفظ الفيديو.");
  return result;
}


export async function controlWithdrawTrainingVideo(uploadId) {
  return trainingRequest('withdrawTrainingVideo', { uploadId });
}


export async function controlPublishVideoViaUploadPost(blob, title, platforms) {
  requireFirebase();
  const user = auth.currentUser;
  if (!user) throw new Error('سجّل الدخول أولاً للنشر عبر Upload-Post.');
  if (!(blob instanceof Blob) || blob.type !== 'video/mp4' || blob.size < 1) throw new Error('ملف MP4 غير صالح.');
  if (!Array.isArray(platforms) || !platforms.length) throw new Error('اختر منصة نشر واحدة على الأقل.');
  const token = await user.getIdToken();
  const base = 'https://us-central1-' + firebaseConfig.projectId + '.cloudfunctions.net/';
  const headers = { 'Content-Type': 'application/json', Authorization: 'Bearer ' + token };
  const create = await fetch(base + 'createSocialPublishUpload', {
    method: 'POST', headers, body: JSON.stringify({ sizeBytes: blob.size, contentType: 'video/mp4' })
  });
  const createPayload = await create.json().catch(() => ({}));
  if (!create.ok || !createPayload.ok) throw new Error(createPayload.error || 'تعذر تجهيز ملف النشر.');
  const uploaded = await fetch(createPayload.uploadUrl, { method: 'PUT', headers: { 'Content-Type': 'video/mp4' }, body: blob });
  if (!uploaded.ok) throw new Error('تعذر رفع ملف MP4 إلى مساحة النشر الخاصة.');
  const publish = await fetch(base + 'publishVideoViaUploadPost', {
    method: 'POST', headers,
    body: JSON.stringify({ uploadId: createPayload.uploadId, title, platforms })
  });
  const publishPayload = await publish.json().catch(() => ({}));
  if (!publish.ok || !publishPayload.ok) throw new Error(publishPayload.error || 'تعذر إرسال الفيديو إلى Upload-Post.');
  return publishPayload;
}


export async function controlGetUploadPostPublishStatus(requestId) {
  requireFirebase();
  const user = auth.currentUser;
  if (!user) throw new Error('سجّل الدخول أولاً.');
  const token = await user.getIdToken();
  const endpoint = 'https://us-central1-' + firebaseConfig.projectId + '.cloudfunctions.net/getUploadPostPublishStatus';
  const response = await fetch(endpoint, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + token },
    body: JSON.stringify({ requestId })
  });
  const payload = await response.json().catch(() => ({}));
  if (!response.ok || !payload.ok) throw new Error(payload.error || 'تعذر قراءة حالة النشر.');
  return payload.status;
}
