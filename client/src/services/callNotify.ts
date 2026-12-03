/**
 * Browser-only incoming-call notifications (the desktop app has its own popup).
 * A tiny service worker (public/call-sw.js) lets the Windows notification carry
 * Accept / Decline buttons, so a minimised browser can still answer the call.
 */

const SW_URL = '/call-sw.js';
let regPromise: Promise<ServiceWorkerRegistration | null> | null = null;

const isDesktopApp = () => Boolean((window as unknown as { electronAPI?: unknown }).electronAPI);

export const notificationsAvailable = () =>
  !isDesktopApp() && typeof window !== 'undefined' && 'Notification' in window && window.isSecureContext;

/** Registers the call service worker once (no-op in the desktop app or without HTTPS). */
export function registerCallWorker(): Promise<ServiceWorkerRegistration | null> {
  if (!notificationsAvailable() || !('serviceWorker' in navigator)) return Promise.resolve(null);
  if (!regPromise) {
    regPromise = navigator.serviceWorker.register(SW_URL, { scope: '/' })
      .then(() => navigator.serviceWorker.ready)
      .catch(() => null);
  }
  return regPromise;
}

/**
 * Asks for notification permission on the user's next click/key press
 * (browsers only show the prompt reliably from a user gesture). Returns a cleanup.
 */
export function askNotificationPermissionOnGesture(): () => void {
  if (!notificationsAvailable() || Notification.permission !== 'default') return () => {};
  const ask = () => {
    cleanup();
    if (Notification.permission === 'default') Notification.requestPermission().catch(() => {});
  };
  const cleanup = () => {
    window.removeEventListener('pointerdown', ask, true);
    window.removeEventListener('keydown', ask, true);
  };
  window.addEventListener('pointerdown', ask, true);
  window.addEventListener('keydown', ask, true);
  return cleanup;
}

export interface CallNotice {
  title: string;
  body: string;
  roomId: string;
  acceptLabel: string;
  declineLabel: string;
}

/** Shows the incoming-call notification. Returns a function that closes it. */
export async function showCallNotification(n: CallNotice): Promise<() => void> {
  if (!notificationsAvailable() || Notification.permission !== 'granted') return () => {};
  const tag = `arabiclab-call-${n.roomId}`;
  const reg = await registerCallWorker();
  if (reg) {
    try {
      await reg.showNotification(n.title, {
        body: n.body,
        tag,
        requireInteraction: true,
        icon: '/favicon.svg',
        data: { roomId: n.roomId },
        // Not in TS's NotificationOptions yet, supported by Chrome/Edge on Windows.
        ...({ actions: [{ action: 'accept', title: n.acceptLabel }, { action: 'decline', title: n.declineLabel }], renotify: true } as object),
      });
      return () => {
        reg.getNotifications({ tag }).then((list) => list.forEach((x) => x.close())).catch(() => {});
      };
    } catch { /* fall back to a plain notification */ }
  }
  try {
    const note = new Notification(n.title, { body: n.body, tag, requireInteraction: true, icon: '/favicon.svg' });
    note.onclick = () => { window.focus(); note.close(); };
    return () => note.close();
  } catch {
    return () => {};
  }
}

/** Accept / Decline / body-click coming back from the notification. */
export function onCallNotificationAction(cb: (action: 'accept' | 'decline' | 'open', roomId: string) => void): () => void {
  if (!('serviceWorker' in navigator)) return () => {};
  const h = (e: MessageEvent) => {
    const d = e.data;
    if (d && d.type === 'incoming-call-action' && typeof d.roomId === 'string') cb(d.action, d.roomId);
  };
  navigator.serviceWorker.addEventListener('message', h);
  try { navigator.serviceWorker.startMessages(); } catch { /* already started */ }
  return () => navigator.serviceWorker.removeEventListener('message', h);
}
