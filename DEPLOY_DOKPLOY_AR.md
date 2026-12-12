# نشر S7G على Dokploy — متغيرات مثل Thekiller S2.1

## ما الذي تغيّر؟

- S7G يستخدم الآن `@supabase/supabase-js` تماماً مثل Thekiller S2.1.
- الاتصال بقاعدة البيانات يتم عبر `SUPABASE_URL` و`SUPABASE_SERVICE_ROLE_KEY`.
- لا يحتاج S7G إلى `DATABASE_URL` أو كلمة مرور PostgreSQL أو `DATABASE_SSL`.
- يبدأ HTTP على `0.0.0.0:3000` حتى لو كانت Supabase تتعذر مؤقتاً، ثم يعيد محاولة الاتصال كل 15 ثانية.
- التخزين يستخدم جداول S7G الموجودة في `supabase/schema.sql`.

## 1. تجهيز قاعدة البيانات

قبل أول تشغيل لهذه النسخة، افتح Supabase الخاص بمشروع S7G ثم SQL Editor، والصق الملف كاملاً:

`supabase/schema.sql`

شغّله مرة واحدة. ينشئ جداول S7G ويفعّل RLS ويمنح صلاحيات الجداول لدور `service_role` فقط. لا تستخدم SQL الخاص بـ Thekiller/ODDXS هنا؛ مخطط البيانات مختلف.

## 2. متغيرات Dokploy

في Environment اجعل المتغيرات التالية (نفس أسماء المتغيرات الموجودة عندك والمستخدمة في Thekiller S2.1):

```env
NODE_ENV=production
PORT=3000
SUPABASE_URL=https://YOUR_PROJECT_REF.supabase.co
SUPABASE_SERVICE_ROLE_KEY=YOUR_SERVICE_ROLE_KEY
TELEGRAM_BOT_TOKEN=YOUR_BOT_TOKEN
BOT_USERNAME=S7GOLDBOT
WEBAPP_URL=https://YOUR-DOMAIN
ADMIN_SECRET=YOUR_LONG_RANDOM_SECRET
BOT_MODE=polling
TONCENTER_API_KEY=YOUR_TONCENTER_API_KEY
```

`PUBLIC_URL` اختياري؛ إذا لم تضفه يستخدم S7G قيمة `WEBAPP_URL` تلقائياً. ويمكن ترك `DEMO_MODE` غير موجود، والقيمة الافتراضية هي `false`.

**لا تضف `DATABASE_URL`**. لا تضع `anon key` مكان `SUPABASE_SERVICE_ROLE_KEY`؛ المطلوب هو Service Role/secret server key الموجود في إعدادات مشروع Supabase. احتفظ به في Dokploy فقط ولا ترفعه إلى GitHub أو الواجهة.

## 3. إعداد Dokploy

1. Build Type = `Dockerfile`.
2. Dockerfile Path = `./Dockerfile`.
3. Container Port / Target Port = `3000`.
4. اربط الدومين بخدمة S7G نفسها، وليس خدمة Thekiller أو خدمة قديمة.
5. إذا كان `BOT_MODE=polling` شغّل نسخة واحدة فقط من التطبيق.
6. احفظ Environment ثم نفّذ Deploy جديد مع Build جديد.

## 4. الاختبار

- `/health` يجب أن يرجع `ok: true` إذا وصل الطلب إلى S7G.
- `/health/ready` يجب أن يرجع `database: ready` بعد نجاح اتصال Supabase.
- `/` واجهة S7G.
- `/admin` لوحة الإدارة.

إذا فتح `/health` لكن أعاد `/health/ready` حالة 503، راجع Logs. ستظهر رسالة Supabase مع اسم العملية والجدول الذي فشل (مثل `read settings` أو `save users`). إذا كان `/health` نفسه يعرض 404 فالمشكلة في Domain/Target Port داخل Dokploy، وليست في متغيرات Supabase.

## تنبيه أمني

إذا سبق أن ظهرت مفاتيح `TELEGRAM_BOT_TOKEN` أو `SUPABASE_SERVICE_ROLE_KEY` أو `ADMIN_SECRET` أو `TONCENTER_API_KEY` في لقطة شاشة منشورة، دوّرها وأنشئ قيماً جديدة. لا ترسل القيم السرية في المحادثة.


## إصلاح فتح Mini App في Telegram

- `WEBAPP_URL` و`PUBLIC_URL` يجب أن يكونا نفس عنوان HTTPS العام الذي أضفته إلى إعداد Main Mini App في `@BotFather`.
- يلزم شهادة TLS صالحة على نفس النطاق. لا تستخدم `http://IP:3000` كرابط Mini App في Telegram.
- S7G 1.2.1 يرسل زر `/start` كرابط مباشر `https://t.me/BOT_USERNAME` مثل Thekiller S2.1. إذا كان التطبيق مسمّى فعيّن `BOT_APP_SHORT_NAME` إلى الاسم القصير الذي أنشأته في BotFather.
- بعد تحديث متغيرات البيئة والإعدادات في BotFather، نفّذ Redeploy ثم أرسل `/start` مجدداً؛ الأزرار القديمة داخل المحادثة تحتفظ بالرابط القديم.
- إن بقيت الشاشة فارغة بسبب فشل ملف JavaScript، ستبقى الآن شاشة بدء HTML تشخيصية بدلاً من خلفية سوداء صامتة.
