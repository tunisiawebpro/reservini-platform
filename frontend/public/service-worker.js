self.addEventListener("push", (event) => {
  if (!event.data) return;
  let message;
  try {
    message = event.data.json();
  } catch {
    message = { title: "Mise à jour de votre commande" };
  }

  const requestedUrl = message.data?.url || "/customer/track.html";
  let targetUrl = "/customer/track.html";
  try {
    const url = new URL(requestedUrl, self.location.origin);
    if (url.origin === self.location.origin)
      targetUrl = `${url.pathname}${url.search}`;
  } catch {
    targetUrl = "/customer/track.html";
  }

  event.waitUntil(
    self.registration.showNotification(
      message.title || "Commande mise à jour",
      {
        body: message.body || "Le statut de votre commande a changé.",
        tag: "reservini-order-status",
        renotify: true,
        data: { url: targetUrl },
      },
    ),
  );
});

self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  const targetUrl = new URL(
    event.notification.data?.url || "/customer/track.html",
    self.location.origin,
  );
  if (targetUrl.origin !== self.location.origin) return;

  event.waitUntil(
    self.clients
      .matchAll({ type: "window", includeUncontrolled: true })
      .then((windows) => {
        const existing = windows.find((client) => {
          const clientUrl = new URL(client.url);
          return (
            clientUrl.origin === self.location.origin &&
            clientUrl.pathname === targetUrl.pathname &&
            clientUrl.search === targetUrl.search
          );
        });
        if (existing) {
          return existing.focus();
        }
        return self.clients.openWindow(targetUrl.href);
      }),
  );
});
