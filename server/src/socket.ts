import { Server as SocketIOServer, Socket } from 'socket.io';
import { SessionUser, coversCabin, verifyUserToken } from './session.js';
import { prisma } from './prisma.js';
import { MAX_CABINS_PER_LAB, cabinLimitOf, cabinSlots, isCabinNumber } from './labs.js';
import { cabinRoom, staffRoom, studentsRoom } from './realtime.js';
import { shareModeForCabin } from './controllers/media.controller.js';
import { sendAllTracks, setupLiveTracks } from './liveTracks.js';
import { applyChange, cleanMark, cleanMarks, DocMarks, loadMarks, MarksChange, saveMarks } from './docMarks.js';

export interface CabinLiveState {
  online: boolean;
  socketId: string | null;
  userId: string | null;
  studentName: string | null;
  cabinNumber: number;
  audioLevel: number; // 0..100
  inCall: boolean;
  handRaised: boolean;
  isScreenShared: boolean;
  isWebcamActive: boolean;
  screenData?: string | null; // lightweight JPEG thumbnail for the grid overview
  lastActive: Date | null;
}

interface SocketUser {
  id: string;
  role: 'ADMIN' | 'PROFESSOR' | 'STUDENT' | string;
  cabinNumber?: number | null;
  name: string;
}

// The live cabins, lab by lab: every lab has its own cabin 1.
type CabinStates = Record<number, CabinLiveState>;
const labStates = new Map<string, CabinStates>();
function statesOf(labId: string): CabinStates {
  let states = labStates.get(labId);
  if (!states) {
    states = {};
    for (let i = 1; i <= MAX_CABINS_PER_LAB; i++) {
      states[i] = {
        online: false, socketId: null, userId: null, studentName: null,
        cabinNumber: i, audioLevel: 0, inCall: false, handRaised: false,
        isScreenShared: false, isWebcamActive: false, screenData: null, lastActive: null,
      };
    }
    labStates.set(labId, states);
  }
  return states;
}

// Grid preview sent by a cabin PC: an embedded picture only, never a link or anything else.
const PREVIEW_IMAGE = /^data:image\/(jpeg|png|webp);base64,/;
const MAX_PREVIEW_CHARS = 1_500_000;

const socketSessionMap = new Map<string, SocketUser>();
interface Broadcast {
  labId: string;
  type: 'ALL' | 'SELECTED';
  selectedCabins: number[];
  title: string;
  options: { hasScreen: boolean; hasWebcam: boolean; hasAudio: boolean };
}
const activeBroadcasts = new Map<string, Broadcast>();

/** "Choose cabins" reaches exactly the chosen cabins - an empty choice is nobody, not everybody. */
const broadcastReaches = (b: Broadcast, labId: string, cabinNumber: number) =>
  b.labId === labId && (b.type !== 'SELECTED' || b.selectedCabins.includes(cabinNumber));

// 1:1 call bookkeeping so a hang-up / disconnect always reaches the right peer.
interface PendingCall { labId: string; callerSocketId: string; callerId: string; callerCabin?: number; ringing: string[] | 'professors'; declined?: Set<string> }
/** `users`: whose the two connections are. A side that has lost the server comes back with a new one. */
interface LiveCall { labId: string; sockets: [string, string]; users: [string, string]; cabins: number[]; bothAwaySince?: number }
const pendingCalls = new Map<string, PendingCall>();
const liveCalls = new Map<string, LiveCall>();

// Active silent-monitor sessions per professor socket (so they can be torn down on disconnect).
const activeMonitors = new Map<string, Map<string, { cabinNumber: number; sessionId: string }>>();

let ioRef: SocketIOServer | null = null;

const isStaffRole = (role?: string) => role === 'PROFESSOR' || role === 'ADMIN';

const authOf = (s?: Socket) => (s?.data as { auth?: SessionUser } | undefined)?.auth;
/** Nothing may be sent to a connection of another lab, whatever id a page names. */
const isInLab = (socketId: unknown, labId: string) =>
  typeof socketId === 'string' && authOf(ioRef?.sockets.sockets.get(socketId))?.labId === labId;

/** How many cabins of the lab are signed in right now. */
export const countOnline = (labId: string, cabinLimit: number) => Object.values(labStates.get(labId) || {}).filter((c) => c.online && c.cabinNumber <= cabinLimit).length;

/**
 * A licence key was used, blocked or unblocked: cabins that are active now start by themselves,
 * the others stop at once. Every page of the lab asks for its account again.
 */
export async function licenseChanged(labId: string) {
  if (!ioRef) return;
  const cabinLimit = await cabinLimitOf(labId);
  ioRef.sockets.sockets.forEach((s) => {
    const a = authOf(s);
    if (a?.labId !== labId) return;
    const wasLicensed = a.licensed;
    a.cabinLimit = cabinLimit;
    if (a.role === 'STUDENT') a.licensed = coversCabin(cabinLimit, a.cabinNumber);
    s.emit('license:changed', {});
    // Ends its calls, broadcast and live view the same way as a lost connection.
    if (wasLicensed && !a.licensed) setTimeout(() => s.disconnect(true), 150);
  });
}

/** Tell every socket of a user their session is over, then drop the connections. */
export function revokeUserSessions(userId: string, reason: 'DISABLED' | 'PASSWORD_RESET' | 'PASSWORD_CHANGED' | 'CABIN_CHANGED') {
  if (!ioRef) return;
  const victims: Socket[] = [];
  ioRef.sockets.sockets.forEach((s) => {
    const a = (s.data as any)?.auth;
    if (a?.id === userId || socketSessionMap.get(s.id)?.id === userId) victims.push(s);
  });
  victims.forEach((s) => s.emit('session:revoked', { reason }));
  setTimeout(() => victims.forEach((s) => s.disconnect(true)), 150);
}

/** A page that has come back another way: its old connection is dead, but only its silence would tell, up to 45 s later.
 *  Until then the server would take the cabin for busy, and a broadcast for still running. */
export function endOldConnection(userId: string, socketId: string) {
  const old = ioRef?.sockets.sockets.get(socketId);
  if (old && authOf(old)?.id === userId) old.disconnect(true);
}

// Teacher-led playback state, so late joiners / reconnects start at the right place.
interface MediaPlayState { labId: string; mediaId: string; targets: 'ALL' | number[]; action: 'play' | 'pause'; time: number; at: number }
const mediaStates = new Map<string, MediaPlayState>();

/** Forget the teacher-led state of a media item (share revoked, playback stopped). */
export function clearMediaState(mediaId: string) {
  mediaStates.delete(mediaId);
}

/** A page names the file it plays: only files of its own lab count. Asked once per file, it never changes. */
const labOfMedia = new Map<string, string>();
async function isMediaOfLab(mediaId: string, labId: string) {
  if (!labOfMedia.has(mediaId)) {
    const item = await prisma.mediaItem.findUnique({ where: { id: mediaId }, select: { labId: true } });
    if (item) labOfMedia.set(mediaId, item.labId);
  }
  return labOfMedia.get(mediaId) === labId;
}

/** Current position of a teacher-led item, advanced by the time it has been playing. */
function snapshotState(s: MediaPlayState) {
  const time = s.action === 'play' ? s.time + (Date.now() - s.at) / 1000 : s.time;
  return { mediaId: s.mediaId, action: s.action, time, targets: s.targets, at: s.at };
}

type LedAction = 'play' | 'pause' | 'seek' | 'stop';
const LED_ACTIONS: LedAction[] = ['play', 'pause', 'seek', 'stop'];
const safeTime = (t: unknown) => (typeof t === 'number' && Number.isFinite(t) ? Math.max(0, t) : 0);

/** Remember what the target cabins hear after this control. */
function noteMediaControl(labId: string, mediaId: string, targets: 'ALL' | number[], action: LedAction, time: number) {
  if (action === 'play') {
    // A cabin has one player: this file replaces another one playing in the same cabins. A file
    // that other cabins also hear keeps its state (one cabin may get its own file in a call).
    const covers = (a: 'ALL' | number[], b: 'ALL' | number[]) =>
      a === 'ALL' || (b !== 'ALL' && b.every((n) => a.map(Number).includes(Number(n))));
    mediaStates.forEach((st, id) => {
      if (id === mediaId || st.labId !== labId || st.action !== 'play' || !covers(targets, st.targets)) return;
      const snap = snapshotState(st);
      mediaStates.set(id, { ...st, action: 'pause', time: snap.time, at: Date.now() });
    });
  }
  if (action === 'stop') { mediaStates.delete(mediaId); return; }
  const next = action === 'seek' ? (mediaStates.get(mediaId)?.action === 'play' ? 'play' : 'pause') : action;
  mediaStates.set(mediaId, { labId, mediaId, targets, action: next, time, at: Date.now() });
}

// ---- Documents opened together: the professor scrolls, the cabins follow ----
/** Place in the document: paragraph / page number, distance from its top, sideways position, zoom, and how
 *  much of it the professor sees from there on (0: not known). */
interface DocView { anchor: number; offset: number; left: number; zoom: number; tall: number }
interface DocSession {
  labId: string; by: string; socketId: string; mediaId: string; title: string; mimeType: string; originalName: string | null;
  targets: 'ALL' | number[]; view: DocView; marks: DocMarks; at: number; closeTimer?: NodeJS.Timeout;
}
const docSessions = new Map<string, DocSession>(); // by professor
const DOC_GRACE_MS = 20000; // a short network drop must not close the document in the cabins

const roomsOf = (labId: string, targets: 'ALL' | number[]) => (targets === 'ALL' ? [studentsRoom(labId)] : targets.map((n) => cabinRoom(labId, n)));
const cabinsOf = (targets: 'ALL' | number[]) => (targets === 'ALL' ? Array.from({ length: MAX_CABINS_PER_LAB }, (_, i) => i + 1) : targets);
const cleanTargets = (t: unknown): 'ALL' | number[] =>
  (t === 'ALL' ? 'ALL' : (Array.isArray(t) ? t : []).map(Number).filter(isCabinNumber));
function cleanView(v: any): DocView {
  const num = (x: unknown, min: number, max: number, d: number) => (typeof x === 'number' && Number.isFinite(x) ? Math.min(max, Math.max(min, x)) : d);
  return { anchor: Math.round(num(v?.anchor, 0, 1e6, 0)), offset: num(v?.offset, -1e5, 1e6, 0), left: num(v?.left, 0, 1, 0), zoom: num(v?.zoom, 0.5, 6, 1), tall: num(v?.tall, 0, 1e5, 0) };
}
const docPayload = ({ by, mediaId, title, mimeType, originalName, view, marks }: DocSession) => ({ by, mediaId, title, mimeType, originalName, view, ...marks });

/** The document a cabin should be showing: the one opened last for it. */
const docFor = (labId: string, cabin: number) => [...docSessions.values()]
  .filter((d) => d.labId === labId).filter((d) => d.targets === 'ALL' || d.targets.includes(cabin)).sort((a, b) => b.at - a.at)[0];

/** A document the professor has open on this cabin's screen can be read there, also without being shared. */
export const isOpenInCabin = (labId: string, mediaId: string, cabin: number) =>
  [...docSessions.values()].some((d) => d.labId === labId && d.mediaId === mediaId && (d.targets === 'ALL' || d.targets.includes(cabin)));

function closeDocSession(by: string) {
  const s = docSessions.get(by);
  if (!s) return;
  clearTimeout(s.closeTimer);
  docSessions.delete(by);
  const rooms = roomsOf(s.labId, s.targets);
  if (rooms.length) ioRef?.to(rooms).emit('doc:close', { by });
  // Another professor's document that was covered by this one comes back.
  cabinsOf(s.targets).forEach((n) => {
    const d = docFor(s.labId, n);
    if (d) ioRef?.to(cabinRoom(s.labId, n)).emit('doc:open', docPayload(d));
  });
}

/** The file was deleted or taken back: close it wherever it is open. */
export function closeDocSessions(mediaId: string) {
  [...docSessions.values()].filter((s) => s.mediaId === mediaId).forEach((s) => {
    ioRef?.to(s.socketId).emit('doc:close', { by: s.by });
    closeDocSession(s.by);
  });
}

/** Both cabins must be allowed by the professor before students may call each other. */
async function peerCallsAllowed(labId: string, cabins: number[]): Promise<boolean> {
  const users = await prisma.user.findMany({
    where: { labId, role: 'STUDENT', cabinNumber: { in: cabins } },
    select: { cabinNumber: true, allowPeerCalls: true, isActive: true },
  });
  return cabins.every((n) => users.some((u) => u.cabinNumber === n && u.allowPeerCalls && u.isActive));
}

export function getConnectedCabinsState(labId: string) {
  return statesOf(labId);
}

function cabinOwnedBy(socket: Socket): number | null {
  const u = socketSessionMap.get(socket.id);
  if (u && u.role === 'STUDENT' && u.cabinNumber) return Number(u.cabinNumber);
  return null;
}

function cabinOfSocket(socketId: string): number | undefined {
  const u = socketSessionMap.get(socketId);
  return u?.role === 'STUDENT' && u.cabinNumber ? Number(u.cabinNumber) : undefined;
}

/** What changed about a cabin, for the staff. Without the picture of its screen: that is big, comes
 *  by itself every few seconds ('cabin-screen-update'), and the page keeps the last one it has. */
function tellCabin(io: SocketIOServer, labId: string, { screenData, ...cabin }: CabinLiveState) {
  io.to(staffRoom(labId)).emit('cabin-updated', cabin);
}

function setCabinInCall(io: SocketIOServer, labId: string, cabinNumber: number | undefined, inCall: boolean) {
  const cabin = cabinNumber ? statesOf(labId)[cabinNumber] : undefined;
  if (!cabin) return;
  cabin.inCall = inCall;
  tellCabin(io, labId, cabin);
}

/** The professor has answered a raised hand: it goes down, also on the student's own screen. */
function lowerHand(io: SocketIOServer, labId: string, cabinNumber: number) {
  const cabin = statesOf(labId)[cabinNumber];
  if (!cabin?.handRaised) return;
  cabin.handRaised = false;
  tellCabin(io, labId, cabin);
  io.to([staffRoom(labId), cabinRoom(labId, cabinNumber)]).emit('hand-lowered', { cabinNumber });
}

/** The call is over: everybody in it hears it, but not the one who said so. */
function endLiveCall(io: SocketIOServer, roomId: string, sayer?: string) {
  const call = liveCalls.get(roomId);
  if (!call) return;
  liveCalls.delete(roomId);
  call.sockets.forEach((s) => { if (s !== sayer) io.to(s).emit('call-ended-by-peer', { roomId }); });
  call.cabins.forEach((c) => setCabinInCall(io, call.labId, c, false));
}

// Longer than it takes to notice that a silent connection is dead (pingInterval + pingTimeout in server.ts).
const CALL_ANSWER_MS = 50 * 1000;
const KEEP_CALL_MS = 2 * 60 * 60 * 1000;

/** One side has lost the server. Picture and voice go directly between the two computers, so the call may well go
 *  on: the other side can tell. When both are away, each one says on its return whether it still runs. */
function sideLost(io: SocketIOServer, roomId: string, call: LiveCall, lost: string) {
  const otherId = call.sockets.find((s) => s !== lost);
  const other = otherId && io.sockets.sockets.get(otherId);
  if (!other) return;
  other.timeout(CALL_ANSWER_MS).emit('call-peer-lost', { roomId }, (err: Error | null, runs?: unknown) => {
    if (!err && runs === true) return;
    // Nothing to end when it is over already, the lost side is back, or the other one is away now too.
    if (liveCalls.get(roomId) === call && call.sockets.includes(lost) && other.connected) endLiveCall(io, roomId);
  });
}

/** Calls whose two sides never came back. */
function forgetOldCalls(io: SocketIOServer) {
  const now = Date.now();
  liveCalls.forEach((c, roomId) => {
    if (c.sockets.some((s) => io.sockets.sockets.has(s))) { c.bothAwaySince = undefined; return; }
    c.bothAwaySince ??= now;
    if (now - c.bothAwaySince > KEEP_CALL_MS) liveCalls.delete(roomId);
  });
}

function dismissRinging(io: SocketIOServer, roomId: string, call: PendingCall, exceptSocketId?: string) {
  const targets = call.ringing === 'professors' ? [staffRoom(call.labId)] : call.ringing;
  targets.forEach((t) => {
    if (t === exceptSocketId) return;
    if (call.ringing === 'professors' && exceptSocketId) io.to(t).except(exceptSocketId).emit('call-dismiss', { roomId });
    else io.to(t).emit('call-dismiss', { roomId });
  });
}

export function setupSocketServer(io: SocketIOServer) {
  ioRef = io;
  console.log('⚡ WebRTC & Classroom Signaling Engine initialized');

  // ---- AUTH: verify JWT on every socket handshake ----
  io.use(async (socket, next) => {
    try {
      const token =
        (socket.handshake.auth && (socket.handshake.auth as any).token) ||
        (socket.handshake.query && (socket.handshake.query as any).token);
      if (!token) return next(new Error('AUTH_REQUIRED'));
      const session = await verifyUserToken(String(token));
      if ('error' in session) return next(new Error(`AUTH_${session.error}`));
      (socket.data as any).auth = session.user;
      next();
    } catch {
      // The login could not be checked (database busy). That does not end it: only this connection
      // is dropped, and the page tries again by itself.
      socket.conn.close();
    }
  });

  io.on('connection', (socket: Socket) => {
    const auth = (socket.data as any).auth as SessionUser;
    console.log(`🔌 Client connected: ${socket.id} (${auth?.role})`);
    // The lab of this connection, for everything below. The app owner has none and does nothing here.
    const labId = auth.labId ?? '';
    const staff = staffRoom(labId);
    const students = studentsRoom(labId);
    const cabinStates = statesOf(labId);

    // Every handler below is guarded: a broken or hostile message from a single PC is
    // dropped, it must never stop the server for the whole class. `data` is always an object.
    const listen = socket.on.bind(socket) as (event: string, handler: (...args: any[]) => unknown) => Socket;
    socket.on = ((event: string, handler: (...args: any[]) => unknown) =>
      listen(event, async (data: unknown, ack?: unknown) => {
        // A cabin that no licence key covers, and the app owner, only wait for news.
        if (event !== 'disconnect' && !(labId && auth.licensed)) return;
        try {
          await handler(data && typeof data === 'object' ? data : {}, ack);
        } catch (e) {
          console.warn(`Ignored a bad "${event}" message from ${auth.username}:`, (e as Error)?.message);
        }
      })) as Socket['on'];

    setupLiveTracks(io, socket, { labId, cabin: () => cabinOwnedBy(socket), isStaff: isStaffRole(auth.role) });

    // Register session using the TRUSTED identity (name/role/cabin from the database).
    socket.on('register-session', () => {
      const { role, cabinNumber, name } = auth;
      socketSessionMap.set(socket.id, { id: auth.id, role, cabinNumber, name });

      if (role === 'PROFESSOR' || role === 'ADMIN') {
        socket.join(staff);
        const shown = Object.values(cabinStates).filter((c) => c.cabinNumber <= cabinSlots(auth.cabinLimit));
        socket.emit('cabin-snapshot', Object.fromEntries(shown.map((c) => [c.cabinNumber, c])));
        sendAllTracks(socket, labId);
      }

      if (role === 'STUDENT') {
        socket.join(students);
        const cabNum = cabinNumber ? Number(cabinNumber) : undefined;
        if (cabNum) {
          socket.join(cabinRoom(labId, cabNum));
          cabinStates[cabNum] = {
            ...cabinStates[cabNum],
            online: true, socketId: socket.id, userId: auth.id,
            studentName: name, lastActive: new Date(),
          };
          tellCabin(io, labId, cabinStates[cabNum]);
          console.log(`💻 Cabin ${cabNum} (${name}) online`);

          // The document the professor has open here, or none (it may have closed while we were away).
          const doc = docFor(labId, cabNum);
          if (doc) socket.emit('doc:open', docPayload(doc));
          else socket.emit('doc:close', {});

          // Late joiner / reconnect: hand over any broadcast that targets this cabin, or none (it may
          // have ended while we were away). A professor who is back after us announces it again.
          const running = [...activeBroadcasts].filter(([, b]) => broadcastReaches(b, labId, cabNum));
          if (!running.length) socket.emit('broadcast:ended', {});
          running.forEach(([profSocketId, b]) => {
            socket.emit('broadcast:incoming', {
              professorSocketId: profSocketId,
              cabinNumber: cabNum,
              title: b.title,
              options: b.options,
            });
          });
        }
      }
    });

    // ---- Grid thumbnail (lightweight JPEG, ~1 fps). Ownership enforced. ----
    socket.on('cabin-screen-frame', (data: { screenData: string }) => {
      const cab = cabinOwnedBy(socket);
      if (!cab) return;
      if (typeof data.screenData !== 'string' || data.screenData.length > MAX_PREVIEW_CHARS || !PREVIEW_IMAGE.test(data.screenData)) return;
      const wasOffline = !cabinStates[cab].online;
      cabinStates[cab].screenData = data.screenData;
      cabinStates[cab].isScreenShared = true;
      cabinStates[cab].online = true;
      cabinStates[cab].socketId = socket.id;
      if (wasOffline) tellCabin(io, labId, cabinStates[cab]);
      io.to(staff).emit('cabin-screen-update', { cabinNumber: cab, screenData: data.screenData });
    });

    socket.on('audio-level-update', (data: { level: number }) => {
      const cab = cabinOwnedBy(socket);
      if (!cab) return;
      cabinStates[cab].audioLevel = Math.min(100, Math.max(0, Number(data.level) || 0));
      cabinStates[cab].online = true;
      cabinStates[cab].socketId = socket.id;
      io.to(staff).emit('cabin-audio-level', { cabinNumber: cab, level: cabinStates[cab].audioLevel });
    });

    socket.on('webcam-active', (data: { active: boolean }) => {
      const cab = cabinOwnedBy(socket);
      if (!cab) return;
      cabinStates[cab].isWebcamActive = Boolean(data.active);
      tellCabin(io, labId, cabinStates[cab]);
    });

    // ---- Hand raise ----
    socket.on('raise-hand', () => {
      const cab = cabinOwnedBy(socket);
      if (!cab) return;
      cabinStates[cab].handRaised = true;
      io.to(staff).emit('hand-raised', {
        cabinNumber: cab,
        studentName: auth.name,
        timestamp: new Date().toISOString(),
      });
      tellCabin(io, labId, cabinStates[cab]);
    });

    socket.on('lower-hand', () => {
      const cab = cabinOwnedBy(socket);
      if (!cab) return;
      cabinStates[cab].handRaised = false;
      tellCabin(io, labId, cabinStates[cab]);
      io.to(staff).emit('hand-lowered', { cabinNumber: cab });
    });

    // The professor has seen the hand and lowers it without a call (or answered by voice in a broadcast).
    socket.on('hand:lower', (data: { cabinNumber?: number }) => {
      if (isStaffRole(auth.role)) lowerHand(io, labId, Number(data.cabinNumber));
    });

    // ---- Generic WebRTC signaling relay (offer/answer/ICE) ----
    socket.on('rtc:signal', (data: {
      toSocketId: string;
      sessionId: string;
      purpose: 'call' | 'monitor' | 'broadcast';
      description?: any;
      candidate?: any;
      meta?: Record<string, string>;
    }) => {
      if (!isInLab(data?.toSocketId, labId)) return;
      if (!isStaffRole(auth.role)) {
        const target = socketSessionMap.get(data.toSocketId);
        let ok = Boolean(target && isStaffRole(target.role));
        if (!ok) {
          for (const c of liveCalls.values()) {
            if (c.sockets.includes(socket.id) && c.sockets.includes(data.toSocketId)) { ok = true; break; }
          }
        }
        if (!ok) {
          for (const p of pendingCalls.values()) {
            if (p.callerSocketId === socket.id && Array.isArray(p.ringing) && p.ringing.includes(data.toSocketId)) { ok = true; break; }
            if (p.callerSocketId === data.toSocketId && Array.isArray(p.ringing) && p.ringing.includes(socket.id)) { ok = true; break; }
          }
        }
        if (!ok) return;
      }
      io.to(data.toSocketId).emit('rtc:signal', {
        fromSocketId: socket.id,
        sessionId: data.sessionId,
        purpose: data.purpose,
        description: data.description,
        candidate: data.candidate,
        meta: data.meta,
      });
    });

    // ---- Silent monitoring (professor subscribes to a cabin's live A/V) ----
    socket.on('monitor:request', (data: { cabinNumber: number; sessionId: string }) => {
      if (auth.role !== 'PROFESSOR' && auth.role !== 'ADMIN') return;
      const cab = cabinStates[Number(data.cabinNumber)];
      if (cab?.online && cab.socketId) {
        if (data.sessionId) {
          const m = activeMonitors.get(socket.id) || new Map();
          m.set(String(data.sessionId), { cabinNumber: Number(data.cabinNumber), sessionId: String(data.sessionId) });
          activeMonitors.set(socket.id, m);
        }
        io.to(cab.socketId).emit('monitor:start', {
          professorSocketId: socket.id,
          sessionId: data.sessionId,
          cabinNumber: Number(data.cabinNumber),
        });
      }
    });

    socket.on('monitor:stop', (data: { cabinNumber: number; sessionId: string }) => {
      if (!isStaffRole(auth.role)) return;
      activeMonitors.get(socket.id)?.delete(String(data?.sessionId));
      const cab = cabinStates[Number(data.cabinNumber)];
      if (cab?.socketId) {
        io.to(cab.socketId).emit('monitor:stop', {
          professorSocketId: socket.id,
          sessionId: data.sessionId,
        });
      }
    });

    // ---- Classroom broadcast (professor -> all / selected cabins) ----
    socket.on('broadcast:start', (data: {
      type: 'ALL' | 'SELECTED';
      selectedCabins?: number[];
      options: { hasScreen: boolean; hasWebcam: boolean; hasAudio: boolean };
      title: string;
    }) => {
      if (auth.role !== 'PROFESSOR' && auth.role !== 'ADMIN') return;
      const selected = (Array.isArray(data.selectedCabins) ? data.selectedCabins : []).map(Number);
      const broadcast: Broadcast = { labId, type: data.type, selectedCabins: selected, title: data.title, options: data.options };
      activeBroadcasts.set(socket.id, broadcast);

      const targets = Object.values(cabinStates)
        .filter((c) => c.online && broadcastReaches(broadcast, labId, c.cabinNumber))
        .map((c) => ({ cabinNumber: c.cabinNumber, socketId: c.socketId }))
        .filter((t) => Boolean(t.socketId)) as { cabinNumber: number; socketId: string }[];

      // Tell professor who to connect to
      socket.emit('broadcast:targets', { professorSocketId: socket.id, targets, title: data.title, options: data.options });
      // Tell each student to open the viewer and expect a WebRTC offer
      targets.forEach((t) => {
        io.to(t.socketId).emit('broadcast:incoming', {
          professorSocketId: socket.id,
          cabinNumber: t.cabinNumber,
          title: data.title,
          options: data.options,
        });
      });
    });

    // Student viewer announces it is ready -> professor creates the sendonly peer + offer
    socket.on('broadcast:viewer-ready', (data: { professorSocketId: string; join?: string }) => {
      const cab = cabinOwnedBy(socket);
      const broadcast = activeBroadcasts.get(data.professorSocketId);
      if (!cab || !broadcast || !broadcastReaches(broadcast, labId, cab)) return;
      io.to(data.professorSocketId).emit('broadcast:viewer-ready', {
        cabinNumber: cab,
        studentSocketId: socket.id,
        join: String(data.join || '').slice(0, 20),
      });
    });

    socket.on('broadcast:stop', () => {
      if (!isStaffRole(auth.role) || !activeBroadcasts.has(socket.id)) return;
      activeBroadcasts.delete(socket.id);
      io.to(students).emit('broadcast:ended', { professorSocketId: socket.id });
    });

    // ---- Teacher-led playback of shared media (sharing itself is REST: /api/media-shares) ----
    socket.on('media:control', async (data: {
      targets: 'ALL' | number[]; mediaId: string; action: 'play' | 'pause' | 'seek' | 'stop'; time?: number;
    }) => {
      if (auth.role !== 'PROFESSOR' && auth.role !== 'ADMIN') return;
      if (!data?.mediaId) return;
      if (!LED_ACTIONS.includes(data.action)) return;
      if (!(await isMediaOfLab(String(data.mediaId), labId))) return;
      const time = safeTime(data.time);
      noteMediaControl(labId, data.mediaId, data.targets, data.action, time);
      const payload = { mediaId: data.mediaId, action: data.action, time };
      if (data.targets === 'ALL') io.to(students).emit('media:control', payload);
      else if (Array.isArray(data.targets)) data.targets.forEach((n) => io.to(cabinRoom(labId, Number(n))).emit('media:control', payload));
    });

    // In a call both sides control a self-paced file: what the student does reaches the professor too.
    // Teacher-led files are refused here, whatever the student's screen shows.
    socket.on('media:student-control', async (data: { mediaId: string; action: LedAction; time?: number }) => {
      const cab = cabinOwnedBy(socket);
      if (!cab || !data?.mediaId || !LED_ACTIONS.includes(data.action)) return;
      const professor = () => {
        for (const c of liveCalls.values()) {
          const other = c.sockets.includes(socket.id) && c.sockets.find((s) => s !== socket.id);
          if (other && isStaffRole(socketSessionMap.get(other)?.role)) return other;
        }
        return null;
      };
      if (!professor()) return;
      const mediaId = String(data.mediaId);
      if (await shareModeForCabin(labId, mediaId, cab).catch(() => null) !== 'student') return;
      const to = professor(); // the call may have ended meanwhile
      if (!to) return;
      const time = safeTime(data.time);
      noteMediaControl(labId, mediaId, [cab], data.action, time);
      io.to(to).emit('media:peer-control', { cabin: cab, mediaId, action: data.action, time });
    });

    // ---- Documents opened together ----
    // `marks` comes only after a network drop: the professor's screen then has the latest ones.
    socket.on('doc:open', async (data: { mediaId: string; targets: 'ALL' | number[]; view?: DocView; marks?: unknown[]; scale?: number }, ack?: (m: DocMarks) => void) => {
      if (!isStaffRole(auth.role) || !data?.mediaId) return;
      const targets = cleanTargets(data.targets);
      const item = await prisma.mediaItem.findUnique({ where: { id: String(data.mediaId), labId } }).catch(() => null);
      if (!item || item.kind !== 'DOCUMENT') return;
      const marks = Array.isArray(data.marks) ? cleanMarks(data) : await loadMarks(item.id);
      if (!socket.connected) return;
      if (Array.isArray(data.marks)) saveMarks(item.id, marks);
      const prev = docSessions.get(auth.id);
      // Same document again = the professor is back after a network drop: the cabins just go on.
      const same = prev?.mediaId === item.id && JSON.stringify(prev.targets) === JSON.stringify(targets);
      if (prev && !same) closeDocSession(auth.id);
      clearTimeout(prev?.closeTimer);
      const session: DocSession = {
        labId, by: auth.id, socketId: socket.id, mediaId: item.id, title: item.title, mimeType: item.mimeType,
        originalName: item.originalName, targets, view: cleanView(data.view), marks,
        at: same && Array.isArray(data.marks) ? prev.at : Date.now(),
      };
      docSessions.set(auth.id, session);
      const rooms = roomsOf(labId, targets);
      // What another professor has opened in a cabin during the drop stays in front there.
      const covered = cabinsOf(targets).filter((n) => docFor(labId, n) !== session).map((n) => cabinRoom(labId, n));
      if (rooms.length) io.to(rooms).except(covered).emit('doc:open', docPayload(session));
      if (typeof ack === 'function') ack(marks);
    });

    socket.on('doc:view', (data: { mediaId: string; view: DocView }) => {
      const s = docSessions.get(auth.id);
      if (!s || s.socketId !== socket.id || s.mediaId !== data?.mediaId) return;
      s.view = cleanView(data.view);
      const rooms = roomsOf(labId, s.targets);
      if (rooms.length) io.to(rooms).emit('doc:view', { by: s.by, mediaId: s.mediaId, view: s.view });
    });

    const ownDoc = (mediaId?: string) => {
      const s = docSessions.get(auth.id);
      return s && s.socketId === socket.id && s.mediaId === mediaId ? s : null;
    };
    // Highlights, drawings, notes and text size: kept, and shown to the cabins.
    socket.on('doc:marks', (data: { mediaId: string } & MarksChange) => {
      const s = ownDoc(data?.mediaId);
      if (!s) return;
      const { next, change } = applyChange(s.marks, data);
      s.marks = next;
      saveMarks(s.mediaId, next);
      const rooms = roomsOf(labId, s.targets);
      if (rooms.length) io.to(rooms).emit('doc:marks', { by: s.by, mediaId: s.mediaId, ...change });
    });
    // The pointer and a line still being drawn: only passed on.
    socket.on('doc:live', (data: { mediaId: string; pointer?: { a: number; x: number; y: number } | null; draft?: unknown; more?: boolean }) => {
      const s = ownDoc(data?.mediaId);
      if (!s) return;
      const n = (x: unknown) => (typeof x === 'number' && Number.isFinite(x) ? x : 0);
      const p = data.pointer;
      const rooms = roomsOf(labId, s.targets);
      if (rooms.length) io.to(rooms).emit('doc:live', {
        by: s.by, mediaId: s.mediaId, pointer: p ? { a: Math.max(0, Math.round(n(p.a))), x: n(p.x), y: n(p.y) } : null,
        draft: data.draft ? cleanMark(data.draft) : null, more: data.more === true,
      });
    });

    socket.on('doc:close', () => { if (docSessions.get(auth.id)?.socketId === socket.id) closeDocSession(auth.id); });

    socket.on('media:state-request', (_data: unknown, ack?: (states: ReturnType<typeof snapshotState>[]) => void) => {
      if (typeof ack !== 'function') return;
      const cab = cabinOwnedBy(socket);
      const isStaff = auth.role === 'PROFESSOR' || auth.role === 'ADMIN';
      let list = [...mediaStates.values()].filter((st) => st.labId === labId)
        .filter((st) => isStaff || (cab != null && (st.targets === 'ALL' || st.targets.map(Number).includes(cab))));
      // A cabin hears one file: the one started last.
      const latest = list.filter((st) => st.action === 'play').sort((a, b) => b.at - a.at)[0];
      if (!isStaff) list = list.filter((st) => st.action !== 'play' || st === latest);
      ack(list.map(snapshotState));
    });

    // ---- 1:1 Calls ----
    socket.on('call-user-request', async (data: {
      fromRole: string; fromName: string; fromCabin?: number;
      targetCabin?: number; targetSocketId?: string;
      callType: 'VIDEO' | 'AUDIO'; roomId: string;
    }) => {
      const base = {
        fromSocketId: socket.id,
        // Never trust the client here: a professor call is auto-accepted by students.
        fromRole: auth.role === 'STUDENT' ? 'STUDENT' : 'PROFESSOR',
        fromName: auth.name,
        fromCabin: auth.role === 'STUDENT' ? cabinOfSocket(socket.id) : undefined,
        callType: data.callType,
        roomId: data.roomId,
      };

      const unavailable = () => socket.emit('call-response-received', {
        accepted: false, responderSocketId: '', roomId: data.roomId, responderName: '', reason: 'UNAVAILABLE',
      });
      const callerCabin = cabinOfSocket(socket.id);
      // The page chooses the name of a call: it must not replace another lab's call.
      const sameName = pendingCalls.get(data.roomId) || liveCalls.get(data.roomId);
      if (sameName && sameName.labId !== labId) return unavailable();

      // Student -> professor (no specific target): ring all professors
      if (auth.role === 'STUDENT' && !data.targetCabin) {
        if (!io.sockets.adapter.rooms.get(staff)?.size) return unavailable();
        pendingCalls.set(data.roomId, { labId, callerSocketId: socket.id, callerId: auth.id, callerCabin, ringing: 'professors' });
        io.to(staff).emit('incoming-call', base);
        return;
      }

      // Student -> student: only between cabins the professor has allowed.
      if (auth.role === 'STUDENT' && data.targetCabin) {
        const target = Number(data.targetCabin);
        const allowed = callerCabin != null && target !== callerCabin
          && await peerCallsAllowed(labId, [callerCabin, target]).catch(() => false);
        if (!allowed) {
          return socket.emit('call-response-received', {
            accepted: false, responderSocketId: '', roomId: data.roomId, responderName: '', reason: 'NOT_ALLOWED',
          });
        }
      }

      // Always resolve the cabin's CURRENT socket (the client copy may be stale).
      let recipient: string | undefined;
      if (data.targetCabin && cabinStates[Number(data.targetCabin)]?.online) {
        recipient = cabinStates[Number(data.targetCabin)].socketId || undefined;
      }
      if (!recipient && isInLab(data.targetSocketId, labId)) {
        recipient = data.targetSocketId;
      }
      if (!recipient || recipient === socket.id) {
        console.warn(`Call target unreachable: cabin=${data.targetCabin}`);
        return unavailable();
      }
      pendingCalls.set(data.roomId, { labId, callerSocketId: socket.id, callerId: auth.id, callerCabin, ringing: [recipient] });
      io.to(recipient).emit('incoming-call', base);
    });

    socket.on('call-response', (data: {
      accepted: boolean; callerSocketId: string; roomId: string;
      responderName: string; responderCabin?: number;
    }) => {
      const pending = pendingCalls.get(data.roomId);
      // Caller already hung up / call already taken by another professor
      if (!pending) {
        if (data.accepted) socket.emit('call-ended-by-peer', { roomId: data.roomId });
        return;
      }
      if (pending.labId !== labId) return;
      // Only somebody who was rung may answer: a student must not take a call to the professor.
      if (pending.ringing === 'professors' ? !isStaffRole(auth.role) : !pending.ringing.includes(socket.id)) return;
      if (!data.accepted && pending.ringing === 'professors') {
        // One professor declining only dismisses their own popup.
        if (!pending.declined) pending.declined = new Set();
        pending.declined.add(socket.id);
        socket.emit('call-dismiss', { roomId: data.roomId });
        const profs = io.sockets.adapter.rooms.get(staff);
        const allDeclined = !profs || [...profs].every((id) => pending.declined!.has(id));
        if (!allDeclined) return;
        pendingCalls.delete(data.roomId);
        io.to(pending.callerSocketId).emit('call-response-received', {
          accepted: false, responderSocketId: socket.id, roomId: data.roomId,
          responderName: auth.name, responderCabin: data.responderCabin, reason: 'DECLINED',
        });
        return;
      }
      pendingCalls.delete(data.roomId);
      dismissRinging(io, data.roomId, pending, socket.id);

      io.to(pending.callerSocketId).emit('call-response-received', {
        accepted: data.accepted,
        responderSocketId: socket.id,
        roomId: data.roomId,
        responderName: auth.name,
        responderCabin: data.responderCabin,
      });
      if (data.accepted) {
        const responderCabin = cabinOfSocket(socket.id);
        const cabins = [pending.callerCabin, responderCabin].filter(Boolean) as number[];
        forgetOldCalls(io);
        liveCalls.set(data.roomId, { labId, sockets: [pending.callerSocketId, socket.id], users: [pending.callerId, auth.id], cabins });
        cabins.forEach((c) => setCabinInCall(io, labId, c, true));
        // The professor and the student talk now: that is the answer to a raised hand, whoever called.
        if (isStaffRole(auth.role) || isStaffRole(socketSessionMap.get(pending.callerSocketId)?.role)) cabins.forEach((c) => lowerHand(io, labId, c));
      }
    });

    // Notify ONLY the peer (never broadcast); also cancels a call still ringing.
    socket.on('call-ended', (data: { targetSocketId?: string; cabinNumber?: number; roomId?: string }) => {
      const roomId = data.roomId || '';
      const pending = pendingCalls.get(roomId);
      if (pending && pending.callerSocketId === socket.id) {
        pendingCalls.delete(roomId);
        dismissRinging(io, roomId, pending);
      }
      const live = liveCalls.get(roomId);
      if (live && live.labId !== labId) return;
      // Everybody but the sender. Someone who lost the network says it from a new connection while the
      // old one is still listed here, so "the other one" could be that dead connection.
      if (live) return endLiveCall(io, roomId, socket.id);
      // One known connection and one named call only: a room name here would end every call in the class.
      if (roomId && data.targetSocketId && isInLab(data.targetSocketId, labId)) {
        io.to(data.targetSocketId).emit('call-ended-by-peer', { roomId });
      }
      setCabinInCall(io, labId, data.cabinNumber ? Number(data.cabinNumber) : undefined, false);
    });

    // Back after a time without the server, and the call still runs between the two computers.
    socket.on('call-resume', (data: { roomId?: string }, ack?: (r: { ok: boolean; peerSocketId: string }) => void) => {
      const call = liveCalls.get(String(data.roomId || ''));
      const me = call && call.labId === labId ? call.users.indexOf(auth.id) : -1;
      if (!call || me < 0) return ack?.({ ok: false, peerSocketId: '' });
      call.sockets[me] = socket.id;
      const cab = cabinOfSocket(socket.id);
      if (cab && call.cabins.includes(cab)) setCabinInCall(io, labId, cab, true);
      const other = call.sockets[1 - me];
      const there = io.sockets.sockets.has(other);
      if (there) io.to(other).emit('call-peer-back', { roomId: data.roomId, socketId: socket.id });
      ack?.({ ok: true, peerSocketId: there ? other : '' });
    });

    // ---- Disconnect cleanup ----
    // Signed out, or sent away by the server: that is no lost network.
    let sentAway = false;
    listen('disconnecting', (reason: unknown) => { sentAway = reason === 'client namespace disconnect' || reason === 'server namespace disconnect'; });
    socket.on('disconnect', () => {
      // End / cancel any call this socket was part of so the other side never hangs.
      pendingCalls.forEach((p, roomId) => {
        if (p.callerSocketId === socket.id) {
          pendingCalls.delete(roomId);
          dismissRinging(io, roomId, p);
        } else if (p.ringing === 'professors') {
          const profs = io.sockets.adapter.rooms.get(staffRoom(p.labId));
          p.declined?.delete(socket.id);
          if (!profs || [...profs].every((id) => p.declined?.has(id))) {
            pendingCalls.delete(roomId);
            io.to(p.callerSocketId).emit('call-response-received', {
              accepted: false, responderSocketId: '', roomId, responderName: '',
              reason: p.declined?.size ? 'DECLINED' : 'UNAVAILABLE',
            });
          }
        } else if (Array.isArray(p.ringing) && p.ringing.includes(socket.id)) {
          pendingCalls.delete(roomId);
          io.to(p.callerSocketId).emit('call-response-received', {
            accepted: false, responderSocketId: '', roomId, responderName: '', reason: 'UNAVAILABLE',
          });
        }
      });
      liveCalls.forEach((c, roomId) => {
        if (!c.sockets.includes(socket.id)) return;
        if (sentAway) endLiveCall(io, roomId, socket.id);
        else sideLost(io, roomId, c, socket.id);
      });

      const doc = docSessions.get(auth.id);
      if (doc?.socketId === socket.id) doc.closeTimer = setTimeout(() => { if (docSessions.get(auth.id) === doc) closeDocSession(auth.id); }, DOC_GRACE_MS);

      if (activeBroadcasts.has(socket.id)) {
        activeBroadcasts.delete(socket.id);
        io.to(students).emit('broadcast:ended', { professorSocketId: socket.id });
      }
      // Professor gone: stop every monitor session it opened.
      const mons = activeMonitors.get(socket.id);
      if (mons) {
        mons.forEach((m) => {
          const cab = cabinStates[m.cabinNumber];
          if (cab?.socketId) io.to(cab.socketId).emit('monitor:stop', { professorSocketId: socket.id, sessionId: m.sessionId });
        });
        activeMonitors.delete(socket.id);
      }
      const session = socketSessionMap.get(socket.id);
      // Student viewer gone: let the broadcasting professor drop that peer. Not when the cabin is already
      // back on a new connection and only the end of its old one was noticed late.
      if (session?.role === 'STUDENT' && session.cabinNumber && cabinStates[Number(session.cabinNumber)]?.socketId === socket.id) {
        const n = Number(session.cabinNumber);
        activeBroadcasts.forEach((b, profSocketId) => {
          if (!broadcastReaches(b, labId, n)) return;
          io.to(profSocketId).emit('broadcast:viewer-left', { cabinNumber: n });
        });
      }
      if (session?.cabinNumber && cabinStates[session.cabinNumber] && cabinStates[session.cabinNumber].socketId === socket.id) {
        const hadHand = cabinStates[session.cabinNumber].handRaised;
        cabinStates[session.cabinNumber] = {
          ...cabinStates[session.cabinNumber],
          online: false, socketId: null, audioLevel: 0, inCall: false,
          handRaised: false, isScreenShared: false, isWebcamActive: false, screenData: null,
        };
        tellCabin(io, labId, cabinStates[session.cabinNumber]);
        if (hadHand) io.to(staff).emit('hand-lowered', { cabinNumber: Number(session.cabinNumber) });
        console.log(`🔌 Cabin ${session.cabinNumber} (${session.name}) offline`);
      }
      socketSessionMap.delete(socket.id);
    });
  });
}
