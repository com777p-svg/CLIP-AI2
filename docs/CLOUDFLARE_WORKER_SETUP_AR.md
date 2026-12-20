# إعداد Cloudflare Worker لبوابة CLIP AI (خاص)

هذه الخطوات تنشر بوابة التحليل فقط. لا تنشر الموقع ولا تنقل ملفات الفيديو، ولا تغيّر واجهة CLIP AI تلقائيًا.

## قبل البدء
- أنشئ حساب Cloudflare، وافتح Workers & Pages.
- تأكد من معرف مشروع Firebase الحقيقي من إعدادات Firebase؛ لا تستخدم اسم المستودع بدلًا منه.
- اعرف النطاق النهائي لموقع CLIP AI. قيمة CORS يجب أن تكون أصل الموقع حرفيًا، مثل `https://example.pages.dev`، من دون مسار أو شرطة أخيرة.
- لا تضع أي API key في GitHub أو ملفات `wrangler.toml` أو متغيرات `VITE_*`.

## 1) إنشاء KV
من Cloudflare:
1. افتح **Workers & Pages → KV**.
2. أنشئ Namespace باسم `CLIPAI_USAGE`.
3. انسخ Namespace ID.
4. افتح إعدادات Worker بعد إنشائه، ثم **Settings → Bindings → Add → KV namespace**.
5. اجعل Variable name هو `USAGE_KV` واختر Namespace `CLIPAI_USAGE`.

> KV هنا عدّاد تجريبي بسيط. ليس عدّادًا ذريًا، لذلك لا نفتح التحليل للعامة اعتمادًا عليه وحده.

## 2) نشر Worker وهو معطّل
من مجلد `workers/api-gateway` شغّل:
```bash
npx wrangler deploy
```
سيكون `ENABLE_ANALYZE=false` افتراضيًا. اختبر:
```
https://YOUR-WORKER.YOUR-SUBDOMAIN.workers.dev/health
```
المتوقع استجابة JSON فيها `ok: true` و`phase: private-preview`.

## 3) إعداد المتغيرات
في **Workers & Pages → clip-ai-api-gateway → Settings → Variables and Secrets**:
- `FIREBASE_PROJECT_ID`: معرف مشروع Firebase الفعلي.
- `ALLOWED_ORIGINS`: أصل موقع CLIP AI المنشور فقط، دون wildcard.
- `ENABLE_ANALYZE`: اتركه `false` في البداية.

أضف مفاتيح المزودين عبر **Secret** وليس Text:
- `GEMINI_API_KEY`
- `OPENAI_API_KEY` (اختياري)
- `ANTHROPIC_API_KEY` (اختياري)

أضف `CLIPAI_AI_PROVIDER_ORDER` مثل `gemini,openai,anthropic` إذا أردت ترتيبًا محددًا. لا تضف إلا مزودين لديك مفاتيحهم وتريد استخدامهم؛ فمحاولات fallback قد تستهلك رصيدًا لدى أكثر من مزود.

## 4) اختبار آمن قبل التفعيل
- شغّل GitHub Actions الخاص بـ **CLIP AI API Gateway CI** وتأكد من نجاحه.
- اختبر `/health`.
- تأكد من أن طلبًا بلا Firebase Bearer token يُرفض بـ `401`.
- تأكد من أن Origin غير المسموح يُرفض.
- لا تفعّل `ENABLE_ANALYZE=true` حتى تكون KV والـ Secrets ومعرف Firebase وCORS صحيحة.

## 5) ربط الواجهة لاحقًا
بعد نجاح اختبار التحليل الحقيقي ومقارنة النتائج مع Firebase، فقط عندها نضع عنوان Worker في متغير البناء:
```
VITE_CLIPAI_AI_API_URL=https://YOUR-WORKER.YOUR-SUBDOMAIN.workers.dev/api/analyze
```
لا نغيّر هذا المتغير الآن. إبقاءه فارغًا يحافظ على مسار Firebase الحالي.

## تنبيهات مهمة
- حصة Cloudflare المجانية تخص تشغيل Worker، ولا تجعل Gemini أو OpenAI أو Anthropic مجانية.
- Worker لا يعالج الفيديو ولا يدرب نموذجًا؛ هو بوابة آمنة لطلبات التحليل النصي/الإطارات المحدودة.
- التحقق الحالي من Firebase ID Token لا يكرر فحص Firebase Admin لإلغاء الجلسات أو تعطيل الحساب فورًا. لهذا نبقيه في private preview إلى أن نعالج هذا الفرق.
- حد KV اليومي الحالي مبدئي وغير ذري؛ نحتاج حماية أقوى ومراقبة قبل الإطلاق العام.
- لا تستخدم CORS Anywhere كـ open proxy؛ لا نريد بوابة مفتوحة يستطيع أي شخص تمرير طلبات عشوائية عبرها.
- لا نستخدم Puter.js لإخفاء مفاتيحنا؛ استدعاء النماذج من المتصفح لا يحمي أسرار CLIP AI ولا يضمن أن استخدام المزود مجاني.
