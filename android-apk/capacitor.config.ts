import type { CapacitorConfig } from "@capacitor/cli";

// APK + browser একসাথে খেলার মূল শর্ত: দুটোই একই গেম সার্ভারে থাকতে হবে।
//
// মোড ১ (সহজ, সুপারিশ): UNO_SERVER_URL-এ শেয়ার করা সার্ভারের লিংক বসাও
//   (Render-এর onrender.com লিংক বা Muse শেয়ার লিংক)। APK খুললেই ওই
//   লিংকের গেম লোড হবে — ব্রাউজারে যারা ওই লিংকে আছে, তাদের সাথেই
//   একই রুম কোডে খেলা যাবে। গেম আপডেট হলেও APK আবার বানাতে হবে না।
//
// মোড ২ (বান্ডল): UNO_SERVER_URL খালি রাখো আর render-deploy/public-এর
//   ফাইলগুলো www/ ফোল্ডারে কপি করো। গেম APK-র ভেতরেই থাকবে; প্রথমবার
//   খুলে হোম স্ক্রিনের "APK + ব্রাউজার একসাথে খেলো" অংশে সার্ভারের
//   ঠিকানা বসিয়ে যুক্ত হতে হবে (একবারই, মনে থাকবে)।
const serverUrl = process.env.UNO_SERVER_URL?.trim();

const config: CapacitorConfig = {
  appId: "com.unomultiplayer.app",
  appName: "UNO Multiplayer",
  webDir: "www",
  ...(serverUrl
    ? {
        server: {
          url: serverUrl,
          cleartext: serverUrl.startsWith("http://"),
        },
      }
    : {}),
};

export default config;
