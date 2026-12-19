self.addEventListener("push", event => {
  const { tag, body } = event.data.json();
  event.waitUntil(self.registration.showNotification("港町", { tag, body }));
});

self.addEventListener("notificationclick", event => {
  event.notification.close();
  event.waitUntil((async () => {
    const windows = await self.clients.matchAll({ type: "window", includeUncontrolled: true });
    const town = windows.find(client => new URL(client.url).pathname === "/");
    return town ? town.focus() : self.clients.openWindow("/");
  })());
});
