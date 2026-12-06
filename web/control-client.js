/**
 * Same-origin client for the CLIP AI control API.
 * Access tokens are held in memory only and are not written to localStorage.
 */
let accessToken = null;
async function request(path, options = {}) {
  const headers = { 'Content-Type': 'application/json', ...(options.headers || {}) };
  if (accessToken) headers.Authorization = 'Bearer ' + accessToken;
  const response = await fetch('/.netlify/functions/control-api?action=' + encodeURIComponent(path), {
    ...options, headers, body: options.body ? JSON.stringify(options.body) : undefined
  });
  const payload = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(payload.error || 'تعذر الاتصال بخادم CLIP AI.');
  return payload;
}
export async function controlHealth() { return request('/health', { method: 'GET' }); }
export async function controlSignUp(email, password) {
  const result = await request('/auth/signup', { method: 'POST', body: { email, password } });
  accessToken = result.access_token || null;
  return result;
}
export async function controlSignIn(email, password) {
  const result = await request('/auth/login', { method: 'POST', body: { email, password } });
  accessToken = result.access_token || null;
  return result;
}
export async function controlGetMe() { return request('/me', { method: 'GET' }); }
export async function controlSignOut() {
  try { if (accessToken) await request('/auth/logout', { method: 'POST', body: {} }); }
  finally { accessToken = null; }
}

/** Uses the in-memory session token without exposing it to other modules. */
export async function controlAnalyzeWithAI(segments, scenes = []) {
  if (!accessToken) throw new Error("سجّل الدخول أولاً لاستخدام تحليل AI السحابي.");
  const response = await fetch("/.netlify/functions/ai-provider-api", {
    method: "POST",
    headers: { "Content-Type": "application/json", Authorization: "Bearer " + accessToken },
    body: JSON.stringify({ segments, scenes })
  });
  const payload = await response.json().catch(() => ({}));
  if (!response.ok || !payload.ok) throw new Error(payload.error || "تعذر تحليل الفيديو باستخدام AI.");
  return payload;
}
