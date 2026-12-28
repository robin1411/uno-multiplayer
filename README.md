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


## Firebase FCM
Set FIREBASE_SERVICE_ACCOUNT_JSON on Render to the Firebase service-account JSON for project uno-multiplayer-c3c1e. The APK registers its FCM token via saveFcmToken; friend-request and game-invite notifications are sent through FCM and Web Push.
