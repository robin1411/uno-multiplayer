// UNO Multiplayer service worker — friend invite notifications.
// The game page polls for invites and asks this worker to show a phone
// notification (Android Chrome requires showNotification from a worker).
// Tapping the notification focuses the game and tells it which invite to
// accept, so the player lands straight in the room — no code to type.

self.addEventListener("install", (event) => {
  event.waitUntil(self.skipWaiting());
});

self.addEventListener("activate", (event) => {
  event.waitUntil(self.clients.claim());
});

// No offline caching (the game needs the server anyway), but a fetch
// handler is what some Chrome versions require before offering
// "Install app" / Add to Home screen for the PWA.
self.addEventListener("fetch", () => {
  // Network passthrough: never call respondWith.
});

self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  const inviteId = event.notification.data && event.notification.data.inviteId;
  event.waitUntil(
    (async () => {
      const windows = await self.clients.matchAll({
        type: "window",
        includeUncontrolled: true,
      });
      for (const client of windows) {
        await client.focus();
        client.postMessage({ type: "uno-invite-click", inviteId });
        return;
      }
      // Game not open anywhere: open it with the invite id; the page
      // accepts that invite as soon as it loads (server checks the
      // invite really belongs to this player).
      await self.clients.openWindow(
        inviteId ? `./?invite=${encodeURIComponent(inviteId)}` : "./",
      );
    })(),
  );
});

// Ready for real web push later: if a push payload ever arrives, show it
// the same way.
self.addEventListener("push", (event) => {
  let data = {};
  try {
    data = event.data ? event.data.json() : {};
  } catch {
    data = { body: event.data ? event.data.text() : "" };
  }
  event.waitUntil(
    self.registration.showNotification(data.title || "UNO Multiplayer", {
      body: data.body || "বন্ধু তোমাকে খেলায় ডাকছে — চাপ দিলেই রুমে ঢুকে যাবে",
      icon: "./icons/icon-192.png",
      badge: "./icons/icon-192.png",
      tag: data.inviteId ? `uno-invite-${data.inviteId}` : "uno-invite",
      renotify: true,
      data: { inviteId: data.inviteId ?? null },
    }),
  );
});
