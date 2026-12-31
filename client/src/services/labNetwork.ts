// Desktop app: two addresses lead to the same lab server, one over the internet and one on the lab network.
// When the one in use stops answering (or takes longer than ANSWER_MS) and the other one works, the page moves
// over and stays signed in. Only the desktop app: in a browser the lab network address gets no microphone.
import { isElectron } from './mediaCapture';
import { refreshBlocked, workAtStake } from './autoRefresh';
import { hasLivePeer } from './rtcEngine';
import { connectedRole, socket } from './socket';

// Also in electron/main.cjs, which chooses between them when the app starts.
const INTERNET: string = import.meta.env.VITE_INTERNET_URL || 'https://arabic.echowkidar.in';
const LAB: string = import.meta.env.VITE_LAB_URL || 'http://10.0.93.68:8080';

const LOOK_EVERY_MS = 10 * 1000;
const LOOK_AGAIN_MS = 3 * 1000;   // after a miss
const ANSWER_MS = 4 * 1000;
const MISSES = 2;                 // and once more just before the page leaves
// Back to the internet address (it is encrypted): only when it is quick, has been for a while, and nobody is at the PC.
const RETURN_ANSWER_MS = 1500;
const RETURN_CHECK_MS = 60 * 1000;
const RETURN_STEADY_MS = 5 * 60 * 1000;
const RETURN_IDLE_MS = 10 * 60 * 1000;

const TOKEN = 'arabic_lab_token';
/** What a person has set on this computer goes along too. */
const SETTINGS = ['arabic_lab_lang', 'arabic_lab_theme', 'arabic_lab_grid_v1', 'arabic_lab_mic_v1', 'arabic_lab_echo_guard'];

/** 'ask': the other address works, but moving there by itself would cut something off (a call, a recording). */
export type NetworkState = 'ok' | 'moving' | 'ask';

const here = window.location.origin;
const there = here === INTERNET ? LAB : here === LAB ? INTERNET : null;
// The server is told which connection is over; the socket itself forgets its id when it loses the server.
let lastSocketId = '';
socket.on('connect', () => { lastSocketId = socket.id || ''; });
const wait = (ms: number) => new Promise((done) => setTimeout(done, ms));

async function answers(address: string, withinMs: number): Promise<boolean> {
  try {
    const res = await fetch(`${address}/api/health`, { cache: 'no-store', signal: AbortSignal.timeout(withinMs) });
    return res.ok && (await res.json())?.status === 'ok'; // not the sign-in page of some Wi-Fi
  } catch {
    return false;
  }
}

/** Opens this app at the other address, signed in as here. false: it stays. */
export async function moveOver(): Promise<boolean> {
  if (!there) return false;
  const along = new URLSearchParams({ moved: '1' });
  try {
    SETTINGS.forEach((key) => { const v = localStorage.getItem(key); if (v !== null) along.set(key, v); });
    const token = localStorage.getItem(TOKEN);
    if (token) {
      const res = await fetch(`${there}/api/auth/handover`, {
        method: 'POST', headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({ socketId: lastSocketId }), signal: AbortSignal.timeout(8000),
      });
      if (!res.ok) return false;
      const { code, staysSignedIn } = await res.json();
      along.set('code', code);
      if (!staysSignedIn) localStorage.removeItem(TOKEN);
    }
  } catch {
    return false;
  }
  window.location.replace(`${there}/#${along}`);
  return true;
}

/** Before the page is drawn: takes over what the page at the other address sent along. */
export async function arrive(): Promise<void> {
  if (!window.location.hash.startsWith('#moved=')) return;
  const along = new URLSearchParams(window.location.hash.slice(1));
  window.history.replaceState(null, '', window.location.pathname);
  try {
    SETTINGS.forEach((key) => { const v = along.get(key); if (v === null) localStorage.removeItem(key); else localStorage.setItem(key, v); });
    localStorage.removeItem(TOKEN); // an older sign-in at this address must not come back to life
    const code = along.get('code');
    if (!code) return;
    const res = await fetch('/api/auth/handover/take', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ code }), signal: AbortSignal.timeout(8000) });
    if (res.ok) localStorage.setItem(TOKEN, (await res.json()).token);
  } catch (e) {
    console.warn('The sign-in could not be taken over:', e); // then the sign-in page
  }
}

export function watchNetwork(tell: (state: NetworkState) => void): () => void {
  if (!isElectron() || !there) return () => {};
  let stopped = false, looking = false, timer = 0, misses = 0;
  let lastInput = Date.now(), lastReturnCheck = Date.now(), steadySince = 0;
  const onInput = () => { lastInput = Date.now(); };
  const events = ['pointerdown', 'pointermove', 'keydown', 'wheel'] as const;
  events.forEach((e) => window.addEventListener(e, onInput, { passive: true, capture: true }));

  const mayReturn = async () => {
    if (here !== LAB || Date.now() - lastReturnCheck < RETURN_CHECK_MS) return false;
    lastReturnCheck = Date.now();
    if (!(await answers(INTERNET, RETURN_ANSWER_MS))) { steadySince = 0; return false; }
    steadySince ||= Date.now();
    return Date.now() - steadySince >= RETURN_STEADY_MS && Date.now() - lastInput >= RETURN_IDLE_MS && !refreshBlocked() && !workAtStake(lastInput);
  };

  const fine = () => { misses = 0; tell('ok'); return LOOK_EVERY_MS; };
  /** Returns how long to wait until the next look. */
  const look = async (): Promise<number> => {
    if (await answers(here, ANSWER_MS)) {
      if (await mayReturn()) await moveOver();
      return fine();
    }
    misses += 1;
    if (misses < MISSES) return LOOK_AGAIN_MS;
    // Neither answers: the server itself is away, and there is nowhere to go. Once it is back, count afresh:
    // after a restart one address may answer a moment before the other.
    if (!(await answers(there, ANSWER_MS))) { misses = 0; tell('ok'); return LOOK_AGAIN_MS; }
    // The server may have come back just now, at both addresses.
    if (await answers(here, ANSWER_MS)) return fine();
    // Not to a student in the professor's call or broadcast: that is not the student's to end.
    if (workAtStake(lastInput)) { tell(connectedRole() === 'STUDENT' && hasLivePeer() ? 'ok' : 'ask'); return LOOK_AGAIN_MS; }
    tell('moving');
    await wait(Math.random() * 2000); // not a whole class in the same moment
    if (!stopped && !(await moveOver())) tell('ok');
    return LOOK_AGAIN_MS;
  };
  const run = async () => {
    if (looking || stopped) return;
    looking = true;
    const pause = await look();
    looking = false;
    if (!stopped) timer = window.setTimeout(run, pause);
  };
  const soon = () => { if (!looking) { clearTimeout(timer); timer = window.setTimeout(run, 1000); } };
  socket.on('disconnect', soon);
  timer = window.setTimeout(run, LOOK_EVERY_MS);

  return () => {
    stopped = true;
    clearTimeout(timer);
    socket.off('disconnect', soon);
    events.forEach((e) => window.removeEventListener(e, onInput, { capture: true }));
  };
}
