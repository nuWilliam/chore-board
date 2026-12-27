// Shows the alerts the house sends to a grown-up's phone, and opens the board when one is tapped.
self.addEventListener('push', function (event) {
  var message = {};
  try { message = event.data ? event.data.json() : {}; } catch (error) { message = {}; }
  event.waitUntil(self.registration.showNotification(message.title || 'Chore board', {
    body: message.body || 'A job is waiting for a grown-up’s OK.',
    tag: message.tag || 'chore-board',
    data: { url: message.url || '/' }
  }));
});

self.addEventListener('notificationclick', function (event) {
  var url = event.notification.data && event.notification.data.url ? event.notification.data.url : '/';
  event.notification.close();
  event.waitUntil(self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then(function (windows) {
    var i;
    for (i = 0; i < windows.length; i += 1) {
      if ('focus' in windows[i]) return windows[i].focus();
    }
    return self.clients.openWindow(url);
  }));
});
