import { useEffect, useSyncExternalStore } from 'react';
import { copyAppStyles } from './callPopup';

/**
 * Browser only (the desktop app has its own popup, see `useCallPinned`): the call in a small window that stays
 * on top of Word and every other program, also while the browser is minimised.
 * One window for all calls: it goes on when the professor changes to another call.
 */
interface PipApi { requestWindow: (o: { width: number; height: number }) => Promise<Window> }
const pipApi = () => (window as unknown as { documentPictureInPicture?: PipApi }).documentPictureInPicture;

let win: Window | null = null;
let root: HTMLElement | null = null;
let opening = false;
let calls = 0;
const listeners = new Set<() => void>();
const setRoot = (next: HTMLElement | null) => { root = next; listeners.forEach((l) => l()); };

/** 'window': picture and buttons. 'video': older browsers, only the picture. */
export const floatKind = (): 'window' | 'video' | null =>
  pipApi() ? 'window' : document.pictureInPictureEnabled ? 'video' : null;

export function closeCallFloat() {
  const w = win;
  win = null;
  if (root) setRoot(null);
  w?.close();
}

/** Must be called from a click (or by the browser itself when the tab is left). */
export async function openCallFloat(opts: { width: number; height: number; title: string; lang: string; dir: string }) {
  const api = pipApi();
  if (!api || win || opening) return;
  opening = true;
  try {
    const w = await api.requestWindow({ width: opts.width, height: opts.height });
    if (calls === 0) { w.close(); return; } // the call ended meanwhile
    const doc = w.document;
    doc.title = opts.title;
    doc.documentElement.lang = opts.lang;
    doc.documentElement.dir = opts.dir;
    copyAppStyles(doc);
    const node = doc.createElement('div');
    doc.body.appendChild(node);
    win = w;
    // Closed with its own X.
    w.addEventListener('pagehide', () => { if (win === w) { win = null; setRoot(null); } });
    setRoot(node);
  } finally {
    opening = false;
  }
}

/** The older kind: the browser floats one video of the page. */
export async function toggleVideoFloat(video: HTMLVideoElement | null) {
  if (document.pictureInPictureElement) await document.exitPictureInPicture();
  else await video?.requestPictureInPicture();
}

const subscribe = (l: () => void) => { listeners.add(l); return () => { listeners.delete(l); }; };

// Desktop app: its popup opens by itself when another program is in front. "Keep on top"
// shows it right away and keeps it while the app is in front too.
let pinned = false;
export const setCallPinned = (on: boolean) => { pinned = on; listeners.forEach((l) => l()); };
export const useCallPinned = () => useSyncExternalStore(subscribe, () => pinned);

/** The node to draw the call in while the floating window is open. Closes after the last call. */
export function useCallFloat(): HTMLElement | null {
  useEffect(() => {
    calls++;
    return () => { if (--calls === 0) { closeCallFloat(); setCallPinned(false); } };
  }, []);
  return useSyncExternalStore(subscribe, () => root);
}
