// Lightweight multi-peer WebRTC manager built on the existing Socket.IO relay.
// Implements the "perfect negotiation" pattern so simultaneous offers (glare)
// never deadlock. One engine instance per browser; peers are keyed by a logical
// sessionId (e.g. "monitor:7:<profSocket>", "call:<roomId>", "bcast:<cab>").
import { socket } from './socket';
import { rtcConfiguration } from './rtcConfig';

export type RtcPurpose = 'call' | 'monitor' | 'broadcast';

// Small side-channel the sender uses to tell the receiver which inbound
// MediaStream is which (e.g. main screen vs. webcam PiP).
export type RtcMeta = Record<string, string | undefined>;

interface PeerEntry {
  pc: RTCPeerConnection;
  sessionId: string;
  remoteSocketId: string;
  purpose: RtcPurpose;
  polite: boolean;
  makingOffer: boolean;
  ignoreOffer: boolean;
  isSettingRemoteAnswerPending: boolean;
  meta: RtcMeta;
  /** Everything we have told the other side, to tell it again after a time without the server. */
  sentMeta: RtcMeta;
  /** The other side has closed the connection (hung up, or its page is gone). */
  closedByOther: boolean;
  /** Kept here on both sides: the browser closes a channel that nothing refers to any more. */
  lines: RTCDataChannel[];
  onTrack?: (stream: MediaStream, track: MediaStreamTrack) => void;
  onState?: (state: RTCPeerConnectionState) => void;
  onMeta?: (meta: RtcMeta) => void;
}

interface SignalMsg {
  fromSocketId: string;
  sessionId: string;
  purpose: RtcPurpose;
  description?: RTCSessionDescriptionInit;
  candidate?: RTCIceCandidateInit;
  meta?: RtcMeta;
}

/** The name of the direct connection of a call. */
export const callSession = (roomId: string) => `call:${roomId}`;
const LINE = 'arabiclab-line';
/** How long the polite side waits for the first offer of the other side before it makes one itself. */
const FIRST_OFFER_MS = 1500;
const peers = new Map<string, PeerEntry>();
// Signals that arrive before the local peer for that session exists (e.g. the
// remote side offered faster than our React effect ran). Replayed on createPeer.
const pending = new Map<string, { at: number; msgs: SignalMsg[] }>();
const PENDING_TTL_MS = 20000;
// Late signals for a session we just closed must not be replayed into a new one.
const recentlyClosed = new Map<string, number>();

// Listen from the start, not from the first peer: in the first call after the page opens, the
// other side's offer can arrive before our peer exists. Missing it left the call at "Connecting...".
socket.on('rtc:signal', (msg: SignalMsg) => { void handleSignal(msg); });

function emitSignal(entry: PeerEntry, data: { description?: any; candidate?: any; meta?: RtcMeta }): void {
  socket.emit('rtc:signal', {
    toSocketId: entry.remoteSocketId,
    sessionId: entry.sessionId,
    purpose: entry.purpose,
    ...data,
  });
}

function bufferSignal(msg: SignalMsg): void {
  const now = Date.now();
  pending.forEach((v, k) => { if (now - v.at > PENDING_TTL_MS) pending.delete(k); });
  recentlyClosed.forEach((t, k) => { if (now - t > PENDING_TTL_MS) recentlyClosed.delete(k); });
  if (recentlyClosed.has(msg.sessionId)) return;
  const slot = pending.get(msg.sessionId) || { at: now, msgs: [] };
  slot.msgs.push(msg);
  pending.set(msg.sessionId, slot);
}

async function handleSignal(msg: SignalMsg): Promise<void> {
  if (!msg?.sessionId) return;
  const entry = peers.get(msg.sessionId);
  if (!entry) { bufferSignal(msg); return; }
  if (msg.fromSocketId) entry.remoteSocketId = msg.fromSocketId;
  const { pc } = entry;
  try {
    if (msg.meta) {
      entry.meta = { ...entry.meta, ...msg.meta };
      entry.onMeta?.(entry.meta);
    }
    if (msg.description) {
      const desc = msg.description;
      const readyForOffer =
        !entry.makingOffer &&
        (pc.signalingState === 'stable' || entry.isSettingRemoteAnswerPending);
      const offerCollision = desc.type === 'offer' && !readyForOffer;
      entry.ignoreOffer = !entry.polite && offerCollision;
      if (entry.ignoreOffer) return;
      entry.isSettingRemoteAnswerPending = desc.type === 'answer';
      await pc.setRemoteDescription(desc);
      entry.isSettingRemoteAnswerPending = false;
      if (desc.type === 'offer') {
        await pc.setLocalDescription();
        emitSignal(entry, { description: pc.localDescription?.toJSON() });
      }
    } else if (msg.candidate) {
      try {
        await pc.addIceCandidate(msg.candidate);
      } catch (e) {
        if (!entry.ignoreOffer) console.warn('addIceCandidate failed', e);
      }
    }
  } catch (e) {
    console.warn('rtc handleSignal error', e);
  }
}

export interface CreatePeerOpts {
  sessionId: string;
  remoteSocketId: string;
  purpose: RtcPurpose;
  polite: boolean;
  localStream?: MediaStream | null;
  onTrack?: (stream: MediaStream, track: MediaStreamTrack) => void;
  onState?: (state: RTCPeerConnectionState) => void;
  onMeta?: (meta: RtcMeta) => void;
}

export function createPeer(opts: CreatePeerOpts): RTCPeerConnection {
  const queued = pending.get(opts.sessionId);
  closePeer(opts.sessionId);
  recentlyClosed.delete(opts.sessionId);

  const pc = new RTCPeerConnection(rtcConfiguration);
  const entry: PeerEntry = {
    pc,
    sessionId: opts.sessionId,
    remoteSocketId: opts.remoteSocketId,
    purpose: opts.purpose,
    polite: opts.polite,
    makingOffer: false,
    ignoreOffer: false,
    isSettingRemoteAnswerPending: false,
    meta: {},
    sentMeta: {},
    closedByOther: false,
    lines: [],
    onTrack: opts.onTrack,
    onState: opts.onState,
    onMeta: opts.onMeta,
  };
  peers.set(opts.sessionId, entry);

  pc.onicecandidate = ({ candidate }) => {
    if (candidate) emitSignal(entry, { candidate: candidate.toJSON() });
  };
  pc.ontrack = (ev) => {
    const stream = ev.streams[0] || new MediaStream([ev.track]);
    entry.onTrack?.(stream, ev.track);
  };
  pc.onconnectionstatechange = () => {
    // Network blip / NAT rebinding: ask for fresh ICE instead of giving up.
    if (pc.connectionState === 'failed') {
      try { pc.restartIce(); } catch { /* noop */ }
    }
    entry.onState?.(pc.connectionState);
  };
  let waited = false;
  pc.onnegotiationneeded = async () => {
    // The first offer comes from one side only. When both made one at the same moment, Chrome went on asking
    // for a new negotiation for ever, some 20 times a second: every such connection slowed both computers down.
    if (entry.polite && !waited && !pc.remoteDescription) {
      waited = true;
      await new Promise((r) => setTimeout(r, FIRST_OFFER_MS));
      // Answered meanwhile (or closed). If something of ours is still missing, the browser asks again by itself.
      if (pc.remoteDescription || pc.signalingState !== 'stable') return;
    }
    try {
      entry.makingOffer = true;
      await pc.setLocalDescription();
      emitSignal(entry, { description: pc.localDescription?.toJSON() });
    } catch (e) {
      console.warn('negotiationneeded error', e);
    } finally {
      entry.makingOffer = false;
    }
  };

  if (opts.localStream) {
    opts.localStream.getTracks().forEach((t) => pc.addTrack(t, opts.localStream as MediaStream));
  }

  // Guarantee negotiation starts even when neither side has a usable media
  // track yet (camera/mic permission denied or not granted, audio-only call
  // with a dead mic, etc.) - addTrack() is what normally fires
  // onnegotiationneeded, so with zero tracks the offer/answer exchange would
  // otherwise never begin and the call would sit at "Connecting..." forever.
  // It also closes at once when the other side does, which the state of the connection does not show.
  try { entry.lines.push(pc.createDataChannel(LINE)); } catch { /* noop */ }
  pc.ondatachannel = ({ channel }) => {
    if (channel.label !== LINE) return; // a page of an older version, which does not keep it open
    entry.lines.push(channel);
    channel.onclose = () => { entry.closedByOther = true; };
  };

  // Replay anything the remote sent before this peer existed.
  if (queued) {
    if (Date.now() - queued.at <= PENDING_TTL_MS) {
      void (async () => { for (const m of queued.msgs) await handleSignal(m); })();
    }
  }
  return pc;
}

// Tell the remote peer which of our streams is which (see RtcMeta).
export function sendMeta(sessionId: string, meta: RtcMeta): void {
  const entry = peers.get(sessionId);
  if (!entry) return;
  entry.sentMeta = { ...entry.sentMeta, ...meta };
  emitSignal(entry, { meta });
}

/** The way to the other side leads through the server again, maybe to a new connection there. What was said
 *  meanwhile did not arrive. */
export function reviveSignalling(sessionId: string, remoteSocketId: string): void {
  const entry = peers.get(sessionId);
  if (!entry) return;
  entry.remoteSocketId = remoteSocketId;
  if (Object.keys(entry.sentMeta).length) emitSignal(entry, { meta: entry.sentMeta });
  const { pc } = entry;
  if (pc.signalingState === 'have-local-offer') emitSignal(entry, { description: pc.localDescription?.toJSON() });
  else if (pc.connectionState === 'failed' || pc.connectionState === 'disconnected') pc.restartIce();
}

/** Do picture and voice get through between the two computers? */
export function peerLine(sessionId: string): 'up' | 'down' | 'closed' {
  const entry = peers.get(sessionId);
  if (entry?.closedByOther) return 'closed';
  return entry?.pc.connectionState === 'connected' ? 'up' : 'down';
}

// Add a track and return its sender so callers can swap it later
// (replaceTrack) without guessing which sender belongs to which stream.
export function addMediaTrack(sessionId: string, track: MediaStreamTrack, stream: MediaStream): RTCRtpSender | null {
  const entry = peers.get(sessionId);
  if (!entry || entry.pc.signalingState === 'closed') return null;
  try {
    return entry.pc.addTrack(track, stream);
  } catch (e) {
    console.warn('addTrack failed', e);
    return null;
  }
}

/** The most a picture we send may take. Every viewer has an encoder of its own on this computer, and without
 *  a limit each one aims for the best picture: a few viewers are then enough to slow a lab PC down. */
export interface VideoLimit { bitrate: number; fps: number; width: number }
export function limitVideo(sender: RTCRtpSender | null | undefined, { bitrate, fps, width }: VideoLimit): void {
  const track = sender?.track;
  if (!sender || track?.kind !== 'video') return;
  try {
    const p = sender.getParameters();
    if (!p.encodings?.length) return;
    p.encodings[0].maxBitrate = bitrate;
    p.encodings[0].maxFramerate = fps;
    p.encodings[0].scaleResolutionDownBy = Math.max(1, (track.getSettings().width || width) / width);
    sender.setParameters(p).catch(() => {});
  } catch { /* an old browser: the picture goes out without a limit */ }
}
export const CAMERA_LIMIT: VideoLimit = { bitrate: 700_000, fps: 24, width: 640 };
/** A camera shown as a small picture in the corner. */
export const SMALL_CAMERA_LIMIT: VideoLimit = { bitrate: 200_000, fps: 12, width: 320 };
export const SCREEN_LIMIT: VideoLimit = { bitrate: 2_500_000, fps: 15, width: 1920 };

export function getSender(sessionId: string, track: MediaStreamTrack): RTCRtpSender | null {
  const entry = peers.get(sessionId);
  if (!entry) return null;
  return entry.pc.getSenders().find((s) => s.track === track) || null;
}

// Swap the track on a known sender, or add it as a new track (renegotiates)
// when there is no sender yet - e.g. screen share during an audio-only call.
export function setOutgoingTrack(
  sessionId: string,
  sender: RTCRtpSender | null,
  track: MediaStreamTrack | null,
  stream: MediaStream,
): RTCRtpSender | null {
  if (sender) {
    sender.replaceTrack(track).catch(() => {});
    return sender;
  }
  if (!track) return null;
  return addMediaTrack(sessionId, track, stream);
}

export function closePeer(sessionId: string): void {
  pending.delete(sessionId);
  const entry = peers.get(sessionId);
  if (!entry) return;
  try {
    entry.pc.ontrack = null;
    entry.pc.ondatachannel = null;
    entry.pc.onicecandidate = null;
    entry.pc.onnegotiationneeded = null;
    entry.pc.onconnectionstatechange = null;
    entry.pc.close();
  } catch { /* noop */ }
  peers.delete(sessionId);
  recentlyClosed.set(sessionId, Date.now());
}

/** Is any sound or picture running between this computer and another one right now? */
export const hasLivePeer = () => Array.from(peers.values()).some((e) => e.pc.connectionState === 'connected');

export function closePeersByPurpose(purpose: RtcPurpose): void {
  Array.from(peers.values())
    .filter((e) => e.purpose === purpose)
    .forEach((e) => closePeer(e.sessionId));
}

export function closeAllPeers(): void {
  Array.from(peers.keys()).forEach(closePeer);
}

export function hasPeer(sessionId: string): boolean {
  return peers.has(sessionId);
}
