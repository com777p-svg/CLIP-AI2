# التعلم الجماعي في CLIP AI

## ما الذي أصبح موجودًا في الكود؟

1. بعد تصدير المونتاج وتقييمه، يستطيع المستخدم اختيار مشاركة تقييمه وإعدادات التحرير.
2. المشاركة تحتاج موافقة واضحة، ثم تأكيدًا إضافيًا قبل الإرسال.
3. الخادم لا يستقبل الفيديو أو الصوت أو نص التفريغ أو الملاحظات الخاصة في مسار التعلم الجماعي.
4. الخادم يحول بيانات التحرير إلى خصائص محدودة (نسبة العرض، التأطير، فئة الجودة، فئة FPS، فئة المدة، الموسيقى، العلامة المائية، والتقييم).
5. تُجمع الخصائص في إحصاءات عامة، بينما تحفظ إيصالات المساهمات في مسار داخلي خاص بالحساب حتى يمكن حذف مساهمات المستخدم عند طلبه.
6. عند تحليل فيديو جديد، يقرأ CLIP AI الأنماط المجمعة ويرسلها إلى Hybrid AI Brain بوصفها مؤشرات ضعيفة، لا قواعد ثابتة.
7. يستطيع المستخدم إيقاف المشاركة وحذف مساهماته السابقة من الإحصاءات. ذاكرته المحلية تبقى على جهازه.

## ملفات التنفيذ

- [محرك التحقق والتجميع الجماعي](../functions/collective-learning.js)
- [اختبارات محرك التعلم الجماعي](../functions/collective-learning.test.js)
- [واجهات Cloud Functions: الإرسال والقراءة والسحب](../functions/index.js)
- [تمرير الأنماط إلى Hybrid AI Brain](../functions/ai-core.js)
- [اختبارات AI Brain](../functions/ai-core.test.js)
- [واجهة الموافقة والتقييم](../web/index.html)
- [ربط الواجهة بالخادم](../web/firebase-client.js)
- [منطق التقييم والإرسال والسحب](../web/creator-brain-ui.js)
- [تصدير وظائف العميل](../web/control-client.js)

## خطوات تفعيل Firebase لاحقًا

> لم ننشر Cloud Functions إلى Firebase بعد. وجود الكود في GitHub لا يعني أن الوظائف تعمل على الإنترنت. يجب إعداد Firebase ونشر الوظائف أولًا.

1. افتح [Firebase Console](https://console.firebase.google.com/) واختر مشروع CLIP AI.
2. فعّل [Firebase Authentication](https://firebase.google.com/docs/auth) بطريقة تسجيل الدخول التي تستخدمها.
3. أنشئ قاعدة [Cloud Firestore](https://firebase.google.com/docs/firestore) في موقع البيانات الذي اخترته. الموقع لا يمكن تغييره بعد الإنشاء.
4. راجع [قواعد أمان Firestore](https://firebase.google.com/docs/firestore/security/get-started). الكتابة إلى مجموعات التعلم الجماعي تتم من الخادم فقط عبر Firebase Admin، وليس من المتصفح.
5. ثبّت [Firebase CLI](https://firebase.google.com/docs/cli) وسجّل الدخول.
6. من مجلد المشروع شغّل:
   `firebase use --add`
7. من مجلد المشروع شغّل:
   `firebase deploy --only functions`
8. تحقق من ظهور الوظائف:
   - `analyzeVideoWithAI`
   - `submitCollectiveEditorialFeedback`
   - `getCollectiveEditorialGuidance`
   - `withdrawCollectiveEditorialParticipation`

## تنبيهات مهمة

- قد يتطلب نشر Cloud Functions تفعيل خطة Blaze وإضافة وسيلة فوترة في Firebase/Google Cloud؛ راجع [أسعار Firebase](https://firebase.google.com/pricing) قبل النشر.
- لا نعد بأن النمط الأعلى تقييمًا سيحقق مشاهدات أو انتشارًا؛ التقييمات الحالية أحكام المستخدمين وليست بيانات احتفاظ حقيقية.
- هذه المرحلة تعلم جماعي قائم على تجميع الإحصاءات والأنماط، وليست تدريبًا آليًا جديدًا لأوزان نموذج عميق.
- المرحلة التالية بعد الاختبار والنشر: ربط بيانات أداء حقيقية من المنصات (مثل متوسط مدة المشاهدة والاحتفاظ والإكمال والمشاركات) عندما تكون متاحة ومصرحًا بها، ثم تقييم الأنماط على بيانات لم تدخل في بنائها.
