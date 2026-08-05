self.addEventListener('push', event => {
  let payload = { title: 'Fridge Alert', body: 'Check your fridge.' };
  try {
    if (event.data) payload = event.data.json();
  } catch (e) {}
  const options = {
    body: payload.body,
    tag: payload.tag || 'fridge-alert',
    renotify: payload.renotify || false,
    icon: payload.icon || '/vite.svg'
  };
  event.waitUntil(self.registration.showNotification(payload.title, options));
});

self.addEventListener('notificationclick', event => {
  event.notification.close();
  event.waitUntil(clients.matchAll({ type: 'window' }).then(windowClients => {
    for (let client of windowClients) {
      if (client.url && 'focus' in client) return client.focus();
    }
    if (clients.openWindow) return clients.openWindow('/');
  }));
});
