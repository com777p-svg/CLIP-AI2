/** Calls the authenticated server-side multi-provider AI gateway. API keys never enter the browser. */
export async function analyzeWithAIProviders({ segments, scenes = [], accessToken }) {
  if (!accessToken) throw new Error("سجّل الدخول أولاً لاستخدام تحليل AI السحابي.");
  const response = await fetch("/.netlify/functions/ai-provider-api", {
    method: "POST",
    headers: { "Content-Type": "application/json", Authorization: "Bearer " + accessToken },
    body: JSON.stringify({ segments, scenes })
  });
  const data = await response.json().catch(() => ({}));
  if (!response.ok || !data.ok) throw new Error(data.error || "تعذر تحليل الفيديو باستخدام AI.");
  return data;
}
