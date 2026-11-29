# MediCore — Free Hosting Setup (Bangla)

এই ZIP-এ Frontend ও Node.js Backend একই Render Web Service থেকে চালানোর জন্য পরিবর্তন করা হয়েছে। Database-এর জন্য TiDB Cloud Starter-এর MySQL-compatible free quota ব্যবহার করা যাবে। Render এবং TiDB—দুটিতে account খুলে একবার configuration দিতে হবে; ZIP একা upload করলেই live হবে না।

## 1) TiDB Cloud-এ free MySQL database তৈরি

1. https://tidbcloud.com/ এ account খুলুন।
2. Create Instance → Starter → **MySQL Compatible** নির্বাচন করুন। Spending limit $0 রাখুন, যাতে free quota-এর বাইরে automatic charge না হয়।
3. Instance তৈরি হলে Connect থেকে connection details নিন।
4. Host, Port, Username, Password লিখে রাখুন। TiDB Starter সাধারণত TLS চায়; এই project-এ `DB_SSL=true` সেট করা আছে।
5. Database/Schema তৈরি করে `database.sql` ফাইলটি একবার import/run করুন। Fresh database-এর জন্য `database.sql` ব্যবহার করবেন; `migration.sql` নয়। `database.sql` আবার চালাবেন না, নইলে seed doctor/admin row duplicate হতে পারে।

## 2) ZIP GitHub-এ দিন

Render Git repository থেকে deploy করে।
1. ZIP extract করুন।
2. GitHub-এ নতুন **Private repository** তৈরি করুন, যেমন `medicore`।
3. Extract করা folder-এর সব project file repository-তে upload/commit করুন। `.env` বা real password কখনো upload করবেন না।

## 3) Render-এ deploy

1. https://render.com/ এ sign up করুন এবং GitHub connect করুন।
2. New → Blueprint নির্বাচন করে `render.yaml` থাকা GitHub repository connect করুন। অথবা New → Web Service দিয়ে repository select করুন।
3. Runtime Node, Build Command `npm install`, Start Command `npm start`, Plan `Free` রাখুন।
4. Environment Variables-এ TiDB থেকে পাওয়া মান বসান:
   - `DB_HOST` = TiDB host
   - `DB_PORT` = TiDB port (সাধারণত 4000)
   - `DB_USER` = TiDB username
   - `DB_PASSWORD` = TiDB password
   - `DB_NAME` = আপনার schema/database name
   - `DB_SSL` = `true`
   - `JWT_SECRET` = কমপক্ষে 32 অক্ষরের random secret
5. Deploy শেষ হলে Render URL খুলুন। `/health` খুললে `ok` দেখাবে; মূল URL-এ MediCore home page আসবে।

## 4) Important notes

- Frontend ও API একই domain-এ চলে; `common.js`-এ আলাদা API URL বসাতে হবে না।
- Render Free Web Service 15 মিনিট request না পেলে sleep করে; পরের request-এ জেগে উঠতে প্রায় এক মিনিট লাগতে পারে।
- TiDB free quota শেষ হলে database request throttle/connection deny হতে পারে। Free quota-এর বাইরে খরচ এড়াতে spending limit $0 রাখুন।
- এটি demo/student project hosting-এর জন্য। Medical/real patient data বা sensitive personal data রাখার আগে proper security, privacy, backups এবং production hosting নিশ্চিত করুন।
- SQL file-এ default admin account-এর hash আছে; plaintext password নিশ্চিতভাবে জানা নেই। Login password অনুমান করে দেওয়া হয়নি।
- `database.sql`-এর seed data এবং project-এর feature logic অপরিবর্তিত রাখা হয়েছে; hosting configuration-ই পরিবর্তন করা হয়েছে।

## Local run

1. `npm install`
2. `.env.example` কপি করে `.env` বানিয়ে local MySQL credentials দিন।
3. Fresh database-এ `database.sql` import করুন।
4. `npm start` চালিয়ে `http://localhost:3000` খুলুন।
