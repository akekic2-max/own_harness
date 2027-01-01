// Läuft im Hintergrund weiter, auch wenn die App geschlossen ist: zeigt Mitteilungen und öffnet beim
// Antippen den passenden Chat.

// iOS nimmt einer App die Mitteilungen weg, wenn sie eine empfängt und nicht zeigt. Darum immer zeigen.
self.addEventListener("push", (event) => {
  const { title, text, place } = event.data.json();
  event.waitUntil(
    self.registration.showNotification(title, {
      body: text,
      icon: "/app-icon.png",
      // Eine neue Mitteilung zum selben Chat ersetzt die alte.
      tag: place.chatId ?? place.groupId,
      data: place,
    }),
  );
});

self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  event.waitUntil(show(event.notification.data));
});

// Ist die App schon offen, wechselt sie dort den Chat. Sonst steht das Ziel in der Adresse.
async function show(place) {
  const [open] = await self.clients.matchAll({ type: "window", includeUncontrolled: true });
  if (!open) return self.clients.openWindow(`/?open=${encodeURIComponent(JSON.stringify(place))}`);
  open.postMessage({ open: place });
  return open.focus();
}
