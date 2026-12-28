# UNO Multiplayer — Android APK + ব্রাউজার একসাথে

মূল কথা: **APK আর ব্রাউজার একই গেম সার্ভারে থাকলেই একই রুমে একসাথে খেলা
যায়।** একজন রুম বানিয়ে ৬ অক্ষরের কোড দেবে, অন্যজন APK বা ব্রাউজার
যেখান থেকেই হোক ওই কোড দিয়ে ঢুকবে — চ্যাট, ভয়েস, GIF সব দুই দিকেই চলবে।
আলাদা সার্ভার হলে রুম মিলবে না, তাই দুই দিকের ঠিকানা হুবহু এক হতে হবে।

শেয়ার করা সার্ভার দুভাবে হতে পারে:

1. **Muse শেয়ার লিংক** — ব্রাউজারে ওই লিংক, APK-তেও ওই লিংক।
2. **নিজের Render সার্ভার** — `render-deploy` ফোল্ডারটা Render-এ ডিপ্লয়
   করলে যে `onrender.com` লিংক পাবে, ব্রাউজারে ওই লিংক আর APK-তেও ওই লিংক।

## APK বানানো — পথ ১: GitHub Actions (Android Studio লাগবে না)

1. এই গেমের ফোল্ডারগুলো (`android-apk/` আর `render-deploy/`) একটা GitHub
   রিপোতে আপলোড করো।
2. `android-apk/.github/workflows/build-apk.yml` ফাইলটা রিপোর রুটে
   `.github/workflows/build-apk.yml` হিসেবে রাখো।
3. GitHub-এ **Actions** ট্যাব → **UNO APK বানাও** → **Run workflow**।
   সার্ভারের লিংকের ঘরে তোমার শেয়ার করা লিংকটা (Render বা Muse শেয়ার
   লিংক) বসিয়ে দাও।
4. বিল্ড শেষ হলে ওই রানের **Artifacts** থেকে `uno-apk` ডাউনলোড করে ফোনে
   বসাও (অজানা উৎস থেকে বসানোর অনুমতি চাইতে পারে)।

## APK বানানো — পথ ২: নিজের কম্পিউটারে

Node.js 20+ আর Android Studio লাগবে। এই ফোল্ডারে:

```bash
npm install
# শেয়ার করা সার্ভারের লিংক বসাও (Windows PowerShell: $env:UNO_SERVER_URL="...")
export UNO_SERVER_URL="https://তোমার-সার্ভার-লিংক"
npx cap add android
npx cap sync android
npx cap open android
```

Android Studio-তে **Build → Build App Bundle(s) / APK(s) → Build APK(s)**।
APK পাবে `android/app/build/outputs/apk/debug/`-এ।

ভয়েস চ্যাটের জন্য `android/app/src/main/AndroidManifest.xml`-এ এই দুটো
অনুমতি যোগ করো (GitHub Actions পথে এটা নিজে থেকেই হয়, সাথে
`MainActivity`-তে অডিও মোড `MODE_IN_COMMUNICATION` + স্পিকারফোনও বসে —
নইলে ফোনের কথা PC-তে নাও যেতে পারে):

```xml
<uses-permission android:name="android.permission.RECORD_AUDIO" />
<uses-permission android:name="android.permission.MODIFY_AUDIO_SETTINGS" />
```

## দুই মোড

- **লিংক মোড (সুপারিশ):** `UNO_SERVER_URL` বসিয়ে বিল্ড করলে APK খুললেই
  ওই সার্ভারের গেম লোড হয়। গেম আপডেট হলে APK আবার বানাতে হয় না।
- **বান্ডল মোড:** `UNO_SERVER_URL` খালি রেখে `render-deploy/public`-এর
  ফাইলগুলো `www/`-তে কপি করে বিল্ড করলে গেম APK-র ভেতরেই থাকে। প্রথমবার
  খুলে হোম স্ক্রিনের **“APK + ব্রাউজার একসাথে খেলো”** অংশে সার্ভারের ঠিকানা
  বসিয়ে **যুক্ত হও** চাপলেই হবে — একবারই, এরপর মনে থাকবে। ব্রাউজারের
  দিকেও একই ঠিকানা থাকতে হবে।

## খেলা শুরু

1. একজন (APK বা ব্রাউজার) রুম বানিয়ে কোডটা অন্যজনকে দাও।
2. অন্যজন কোড দিয়ে ঢোকো। ব্যস — একই টেবিল।

ঝামেলা ছাড়া অ্যাপের মতো অভিজ্ঞতা চাইলে ফোনের Chrome-এ গেমের লিংক খুলে
মেনু থেকে **Add to Home screen** দিলেও আইকন পেয়ে যাবে, সেটাও একই সার্ভারেই
থাকবে।

## নতুন APK পুরনোটার ওপর install (একবারের সেটআপ)

GitHub Actions-এর প্রতিটা রান নতুন debug signing key বানায়, আর Android
আলাদা key-তে সাইন করা APK পুরনোটার ওপর বসাতে দেয় না — প্রতিবার uninstall
করতে হয় (নাম/বন্ধুদের পরিচয় মুছে যায়)। একবার একটা নিজের keystore বানিয়ে
রিপোর secret-এ রাখলে সব build একই key-তে সাইন হবে আর update সরাসরি
পুরনো অ্যাপের ওপর বসবে:

1. নিজের কম্পিউটারে keystore বানাও (একবারই, ফাইলটা যত্নে রাখো):
   `keytool -genkeypair -v -keystore uno-release.keystore -alias uno -keyalg RSA -keysize 2048 -validity 10000`
2. Base64 করো: `base64 -w0 uno-release.keystore`
3. GitHub রিপো → Settings → Secrets and variables → Actions-এ যোগ করো:
   `ANDROID_KEYSTORE_BASE64` (base64 লেখাটা), `ANDROID_KEYSTORE_PASSWORD`,
   `ANDROID_KEY_ALIAS` (`uno`), `ANDROID_KEY_PASSWORD`।
4. এরপরের প্রতিটা APK একই key-তে সাইন হবে। শুধু প্রথমবার (আগের debug APK
   থেকে আসার সময়) একবার uninstall করে বসাতে হবে, তারপর থেকে update
   সরাসরি বসবে। প্রতিটা build-এর versionCode-ও নিজে থেকে বাড়ে।
