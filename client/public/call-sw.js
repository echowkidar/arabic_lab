/* Arabic Language Lab — incoming-call notifications (browser only).
 * Lets the professor Accept / Decline a call straight from the Windows
 * notification while the browser is minimised or in the background.
 * No fetch handler: this worker never caches or intercepts the site. */

self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', (event) => event.waitUntil(self.clients.claim()));

self.addEventListener('notificationclick', (event) => {
  const note = event.notification;
  const data = note.data || {};
  // Body click (no button) opens the page; the call keeps ringing there.
  const action = event.action === 'accept' || event.action === 'decline' ? event.action : 'open';
  note.close();

  event.waitUntil((async () => {
    const all = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
    // Every lab tab hears it; only the tab ringing for this roomId acts on it.
    all.forEach((c) => c.postMessage({ type: 'incoming-call-action', action, roomId: data.roomId }));
    const target = all.find((c) => c.visibilityState === 'visible') || all[0];
    if (target) {
      if (action !== 'decline' && 'focus' in target) {
        try { await target.focus(); } catch { /* focus not allowed */ }
      }
    } else if (action !== 'decline' && self.clients.openWindow) {
      await self.clients.openWindow(self.registration.scope);
    }
  })());
});
