import { useEffect, useState } from 'react';

export interface MainWindowState { visible: boolean; minimized: boolean; focused: boolean }

type ElectronCallApi = {
  getWindowState?: () => Promise<MainWindowState>;
  onWindowState?: (cb: (s: MainWindowState) => void) => () => void;
  showMainWindow?: () => Promise<void>;
  resizeCallPopup?: (size: { width: number; height: number }) => Promise<void>;
  incomingPopup?: boolean;
};

const api = (): ElectronCallApi | undefined => (window as unknown as { electronAPI?: ElectronCallApi }).electronAPI;

/** True when the desktop app supports the floating call popup (EXE v1.7+). */
export const popupSupported = () => Boolean(api()?.onWindowState && api()?.getWindowState);

/** True when the desktop app has the separate always-on-top incoming-call popup window. */
export const incomingPopupSupported = () => Boolean(api()?.incomingPopup);

/** Desktop app: tells when its window is opened, closed, minimised or left. */
export const watchMainWindow = (cb: (s: MainWindowState) => void) => api()?.onWindowState?.(cb);

export const showMainWindow =() => { void api()?.showMainWindow?.(); };
export const resizeCallPopup = (width: number, height: number) => { void api()?.resizeCallPopup?.({ width, height }); };

const browserState = (): MainWindowState => ({
  visible: document.visibilityState === 'visible',
  minimized: false,
  focused: document.hasFocus(),
});

/** Whether the main app window is on screen and in front (Electron), or the tab is active (browser). */
export function useMainWindowState(): MainWindowState {
  const [state, setState] = useState<MainWindowState>(() => browserState());

  useEffect(() => {
    const a = api();
    if (a?.onWindowState && a.getWindowState) {
      let alive = true;
      a.getWindowState().then((s) => { if (alive && s) setState(s); }).catch(() => {});
      const off = a.onWindowState((s) => setState(s));
      return () => { alive = false; off?.(); };
    }
    const update = () => setState(browserState());
    window.addEventListener('focus', update);
    window.addEventListener('blur', update);
    document.addEventListener('visibilitychange', update);
    return () => {
      window.removeEventListener('focus', update);
      window.removeEventListener('blur', update);
      document.removeEventListener('visibilitychange', update);
    };
  }, []);

  return state;
}

/** When each popup was last closed, by name. */
const closedAt = new Map<string, number>();

/** Gives another window of the app the same look. */
export function copyAppStyles(doc: Document) {
  doc.documentElement.dataset.theme = document.documentElement.dataset.theme || 'dark';
  document.querySelectorAll('style, link[rel="stylesheet"]').forEach((node) => {
    const clone = node.cloneNode(true) as HTMLElement;
    if (node instanceof HTMLLinkElement) (clone as HTMLLinkElement).href = node.href; // absolute URL
    doc.head.appendChild(clone);
  });
  doc.body.style.margin = '0';
  doc.body.style.overflow = 'hidden';
  doc.body.style.background = 'var(--bg-surface-elevated)';
}

/**
 * Opens the frameless always-on-top call popup (handled by the Electron main
 * process for the window name `arabiclab-call`) and returns a node to portal into.
 * The app's stylesheets are copied so the popup uses the same design system.
 */
export function usePopupWindow(open: boolean, opts: { width: number; height: number; title: string; lang: string; dir: string; name?: string }): HTMLElement | null {
  const [container, setContainer] = useState<HTMLElement | null>(null);
  const { width, height, title, lang, dir, name = 'arabiclab-call' } = opts;

  useEffect(() => {
    if (!open) return;
    let w: Window | null = null;
    let timer: number | undefined;
    const start = (again = true) => {
      w = window.open('', name, `width=${width},height=${height}`);
      if (!w) return;
      let doc: Document;
      try {
        doc = w.document;
      } catch {
        // Left over from this app at the other address of the server (labNetwork.ts): not ours to write in.
        w.close();
        w = null;
        if (again) timer = window.setTimeout(() => start(false), 300);
        return;
      }
      doc.title = title;
      doc.documentElement.lang = lang;
      doc.documentElement.dir = dir;
      doc.head.innerHTML = '';
      doc.body.innerHTML = '';
      copyAppStyles(doc);
      const root = doc.createElement('div');
      root.style.height = '100vh';
      doc.body.appendChild(root);
      setContainer(root);
    };
    // The next call takes over the popup of the one that just ended: let the old window go
    // first, or window.open finds it by its name and it closes under the new call.
    const wait = 300 - (performance.now() - (closedAt.get(name) ?? -300));
    if (wait > 0) timer = window.setTimeout(start, wait); else start();
    // The page goes away in the middle of a call: nothing else would close the window.
    const leave = () => { try { w?.close(); } catch { /* already closed */ } };
    window.addEventListener('pagehide', leave);
    return () => {
      clearTimeout(timer);
      window.removeEventListener('pagehide', leave);
      setContainer(null);
      if (!w) return;
      closedAt.set(name, performance.now());
      try { w.close(); } catch { /* already closed */ }
    };
  // Size changes are applied with resizeCallPopup; don't reopen the window for them.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, name]);

  useEffect(() => {
    if (!container) return;
    const doc = container.ownerDocument;
    doc.title = title;
    doc.documentElement.lang = lang;
    doc.documentElement.dir = dir;
  }, [container, title, lang, dir]);

  return container;
}
