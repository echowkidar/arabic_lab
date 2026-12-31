// Desktop app: load a newly deployed version of these screens by itself.
// The app keeps running in the tray after its window is closed, so without this
// a lab PC can show an old version for days. It reloads only while nobody is
// using the app: never during a call, monitoring, broadcast, recording or playback.
import { isElectron } from './mediaCapture';
import { MainWindowState, watchMainWindow } from './callPopup';
import { getLearnerSession } from './learnerSession';
import { reloadQuietly } from './ownReload';
import { hasLivePeer } from './rtcEngine';

const TICK_MS = 30 * 1000;
const CHECK_EVERY_MS = 5 * 60 * 1000;
const IDLE_MS = 2 * 60 * 1000; // no mouse / keyboard for this long
const DONE_KEY = 'arabic_lab_refreshed_to';
const BUNDLE = /assets\/index-[\w-]+\.js/;

const holds = new Set<string>();

/** Block (or allow again) the automatic refresh while something is going on. */
export function holdRefresh(key: string, on: boolean): void {
  if (on) holds.add(key);
  else holds.delete(key);
}

/** Something on screen would be lost or interrupted by a reload. */
export function refreshBlocked(): boolean {
  if (holds.size > 0 || getLearnerSession()) return true;
  if (document.querySelector('.modal-backdrop, [role="dialog"]')) return true;
  return Array.from(document.querySelectorAll<HTMLMediaElement>('audio, video'))
    .some((m) => !m.paused && !m.ended && !m.muted);
}

/** These are over when the server is lost. A call or broadcast that still runs is seen by its live connection. */
const GONE_WITH_SERVER = ['app', 'hand', 'monitored', 'doc', 'tracks-watched'];
/** The server cannot be reached any more: would leaving this page now still cut something off or lose it? */
export function workAtStake(lastInput: number): boolean {
  if (Array.from(holds).some((h) => !GONE_WITH_SERVER.includes(h)) || getLearnerSession() || hasLivePeer()) return true;
  // Somebody may be typing in an open window.
  return Date.now() - lastInput < 60 * 1000 && Boolean(document.querySelector('.modal-backdrop, [role="dialog"]'));
}

/** Bundle name of the version on the server, or null if it can't be loaded now. */
async function deployedBundle(): Promise<string | null> {
  try {
    const page = await fetch(window.location.pathname, { cache: 'no-store' });
    const name = page.ok ? (await page.text()).match(BUNDLE)?.[0] : undefined;
    if (!name) return null;
    // Half-finished deploy: reloading now would leave a broken page on screen.
    const file = await fetch(new URL(name, window.location.href), { method: 'HEAD', cache: 'no-store' });
    return file.ok ? name : null;
  } catch {
    return null; // offline or server restarting: try again later
  }
}

export function startAutoRefresh(): () => void {
  const current = document.querySelector('script[src*="assets/index-"]')?.getAttribute('src')?.match(BUNDLE)?.[0];
  if (!isElectron() || !current) return () => {};

  let lastInput = Date.now();
  let lastCheck = Date.now();
  let updateWaiting = false;
  let checking = false;
  const onInput = () => { lastInput = Date.now(); };
  const events = ['pointerdown', 'pointermove', 'keydown', 'wheel'] as const;
  events.forEach((e) => window.addEventListener(e, onInput, { passive: true, capture: true }));

  const free = () => Date.now() - lastInput >= IDLE_MS && !refreshBlocked();

  /** `opened`: the window was closed and is opened again. Nobody has begun anything yet: no need to wait. */
  const tick = async (opened = false) => {
    if (checking || (!opened && (updateWaiting ? !free() : Date.now() - lastCheck < CHECK_EVERY_MS))) return;
    checking = true;
    lastCheck = Date.now();
    const latest = await deployedBundle();
    checking = false;
    if (!latest) return;
    // Already reloaded for this version and still on the old one: don't loop.
    updateWaiting = latest !== current && sessionStorage.getItem(DONE_KEY) !== latest;
    if (!updateWaiting || (opened ? refreshBlocked() : !free())) return;
    sessionStorage.setItem(DONE_KEY, latest);
    // Somebody has just opened the window: that is a start like any other.
    if (opened) window.location.reload();
    else reloadQuietly();
  };
  const timer = window.setInterval(() => { void tick(); }, TICK_MS);

  let visible = true;
  const unwatch = watchMainWindow((s: MainWindowState) => {
    if (s.visible && !visible) void tick(true);
    visible = s.visible;
  });

  return () => {
    clearInterval(timer);
    unwatch?.();
    events.forEach((e) => window.removeEventListener(e, onInput, { capture: true }));
  };
}
