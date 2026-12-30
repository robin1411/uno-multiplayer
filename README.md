# UNO Multiplayer — Render-এ ডিপ্লয়

এই ফোল্ডারটা পুরো গেম: ব্রাউজার ক্লায়েন্ট (`public/`), গেম সার্ভার
(`server.mjs`, আগে থেকে বান্ডল করা — কোনো `npm install` লাগবে না),
আর সোর্স (`src/`)। Node 22.5+ লাগবে (Render-এ `render.yaml`-ই সেট করে দেবে)।

## ধাপ

1. এই `render-deploy` ফোল্ডারটা একটা GitHub রিপোতে আপলোড করো
   (ফোল্ডারটা রিপোর ভেতরে থাকলেও চলবে)।
2. Render ড্যাশবোর্ড → **New → Web Service** → রিপোটা বেছে নাও।
3. **Root Directory** দাও `render-deploy`
   (রিপোর রুটেই ফোল্ডারের ফাইলগুলো থাকলে Root Directory খালি রাখো)।
4. বাকি সেটিং `render.yaml` থেকে আসবে। না এলে নিজে দাও:
   - Build Command: খালি / `echo ok`
   - Start Command: `node server.mjs`
   - Instance Type: Free
5. **Create Web Service** → ডিপ্লয় শেষ হলে `https://....onrender.com`
   লিংকটাই গেমের ঠিকানা। বন্ধুদের ওই লিংক + রুম কোড দিলেই খেলা যাবে।

## যা জানা দরকার

- **ফ্রি প্ল্যান ঘুমায়:** ~১৫ মিনিট ব্যবহার না হলে সার্ভিস ঘুমিয়ে যায়;
  পরের বার ঢুকতে ~১ মিনিট লাগতে পারে। খেলা চলাকালীন ঘুমায় না।
- **ডেটা অস্থায়ী:** রিস্টার্ট/রিডিপ্লয়ে রুম, স্কোর, লিডারবোর্ড মুছে যায়
  (ফ্রি প্ল্যানে স্থায়ী ডিস্ক নেই)। চলমান খেলা ঠিক থাকে।
- **ভয়েস চ্যাট:** Render-এর HTTPS লিংকে চলবে (মাইকের অনুমতি লাগবে)।
  কিছু নেটওয়ার্কে (কড়া NAT) সরাসরি সংযোগ নাও হতে পারে — তখন চ্যাট আছে।
- **লোকালি চালাতে:** `node server.mjs` তারপর ব্রাউজারে
  `http://localhost:10000` (পোর্ট বদলাতে `PORT=8080 node server.mjs`)।
- সোর্স থেকে আবার বান্ডল করতে (গেম আপডেট হলে): এই ফোল্ডারে
  `bun rebuild.mjs <ক্লায়েন্ট-বিল্ড-ফোল্ডার>` চালালেই সার্ভার ইঞ্জিন
  (`src/actions.ts` + `server.mjs`) আর ক্লায়েন্ট (`public/`) দুটোই
  হালনাগাদ হয়ে যাবে।

## Gmail account (Google sign-in)

হ্যাঁ, করা যায় — কোড তৈরি আছে। Gmail দিয়ে ঢুকলে স্কোর, বন্ধু,
প্রোফাইল আর ছবি account-এর সঙ্গে যুক্ত থাকে; অন্য ডিভাইসে একই
Gmail দিয়ে ঢুকলেই সেই data সেখানে চলে আসে। পাসওয়ার্ড গেমে
আসে না: Google নিজে যাচাই করে একটা signed ID token দেয়, সার্ভার
সেটার signature/issuer/audience/expiry যাচাই করেই account ধরে।

চালু করতে একবারের সেটআপ লাগবে (এটা ছাড়া বাটন আসবে না, guest
খেলা আগের মতোই চলবে):

1. [Google Cloud Console](https://console.cloud.google.com/) →
   একটা project বেছে নাও (বা নতুন বানাও) → **APIs & Services →
   OAuth consent screen**: External, অ্যাপের নাম "UNO
   Multiplayer", নিজের email দাও, Save।
2. **APIs & Services → Credentials → Create credentials → OAuth
   client ID → Web application**।
   - **Authorized JavaScript origins**-এ গেমের ঠিকানা দাও, যেমন
     `https://uno-multiplayer-fimr.onrender.com`
     (শেষে `/` নয়)। লোকাল টেস্টের জন্য `http://localhost:10000`-ও
     যোগ করতে পারো।
   - Redirect URI লাগবে না।
3. তৈরি হওয়া **Client ID** (`....apps.googleusercontent.com`)
   কপি করো। Client secret লাগবে না, কোথাও বসাবেও না।
4. Render ড্যাশবোর্ড → সার্ভিস → **Environment** →
   `GOOGLE_CLIENT_ID` = ওই Client ID → Save (সার্ভিস restart
   হবে)। হোম স্ক্রিনে "Gmail account" অংশে তখন Google-এর
   sign-in বাটন আসবে।

খেয়াল রাখো:

- **অ্যাপের (APK) ভেতরে** Google web sign-in বন্ধ রাখে
  (WebView-তে OAuth নিষেধ)। APK-তে Gmail sign-in পেতে native
  sign-in লাগবে — `android-apk/README.md`-র ৬ নম্বর অংশ দেখো।
  ব্রাউজার/PWA-তে সরাসরি চলবে।
- **Data স্থায়ী হওয়া আলাদা বিষয়:** account শুধু "কার data"
  সেটা চেনে; data থাকে এই সার্ভারের ডেটাবেসে। Render ফ্রি
  প্ল্যানে ডিস্ক অস্থায়ী বলে restart/redeploy-তে ডেটাবেস মুছে
  গেলে account-এর data-ও যাবে। সত্যিকারের স্থায়ী save চাইলে
  হয় Render-এর persistent disk (paid instance লাগে), নয়তো
  বাইরের স্থায়ী ডেটাবেস (যেমন Turso/Supabase free) জুড়তে হবে —
  account system তার ওপরেই কাজ করবে, কোড বদলাতে হবে না।

## APK + ব্রাউজার একসাথে

এই সার্ভারটাই দুই দিকের শেয়ার করা ঠিকানা:

- **ব্রাউজার:** Render-এর `onrender.com` লিংক খুললেই খেলা যাবে।
  ফোনে Chrome থেকে **Add to Home screen** দিলে অ্যাপের মতো আইকনও পাবে
  (manifest + আইকন `public/`-এ দেওয়া আছে)।
- **APK:** `android-apk/` ফোল্ডারের প্রজেক্টে এই লিংকটা বসিয়ে বিল্ড করলে
  অ্যাপ সরাসরি এই সার্ভারের গেম খুলবে। বান্ডল মোডের APK হলেও সমস্যা নেই —
  সার্ভার CORS অনুমতি দেয়, তাই অ্যাপের ভেতরে হোম স্ক্রিনের
  **“APK + ব্রাউজার একসাথে খেলো”** অংশে এই লিংক বসিয়ে যুক্ত হলেই
  ব্রাউজারের খেলোয়াড়দের সাথে একই রুম কোডে খেলা যাবে।

## Secret বসানো (Render dashboard → Environment)

এই zip-এ কোনো secret নেই। নিজে বসাতে হবে:

1. **FIREBASE_SERVICE_ACCOUNT_JSON** — Firebase Admin SDK JSON file-এর
   পুরো লেখাটা value হিসেবে বসাও (app বন্ধ থাকলে notification-এর জন্য)।
   এই file কারো সঙ্গে share কোরো না, GitHub-এও তুলো না।
2. **GOOGLE_CLIENT_ID** — Google Cloud-এর Web OAuth client ID
   (Gmail sign-in-এর জন্য)। Google Cloud console-এ Authorized
   JavaScript origins-এ Render-এর https link-টা যোগ করতে হবে।
