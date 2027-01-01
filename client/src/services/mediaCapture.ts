// Media capture helpers shared by calls, monitoring and broadcast.
// In the Electron desktop app, getDisplayMedia is auto-granted by the main
// process (electron/main.cjs) which also attaches *system/loopback audio*, so
// desktop/video playback sound is captured - not just the microphone.

import { autoMic, findMic, getMicChoice } from './micDevices';

// Opens the microphone chosen in the mic settings, or the automatic one (headset
// before webcam, to avoid echo). If it is unplugged or fails, falls back to the
// Windows default so a call never loses its voice.
export async function getMicStream({ autoGain = true } = {}): Promise<MediaStream> {
  const open = (deviceId?: string) => navigator.mediaDevices.getUserMedia({
    audio: {
      ...(deviceId ? { deviceId: { exact: deviceId } } : {}),
      echoCancellation: true, noiseSuppression: true, autoGainControl: autoGain,
    },
    video: false,
  });
  const pick = async () => {
    const all = await navigator.mediaDevices.enumerateDevices().catch(() => [] as MediaDeviceInfo[]);
    const mic = findMic(getMicChoice(), all.filter((d) => d.kind === 'audioinput')) || autoMic(all);
    return { id: mic?.deviceId, namesHidden: !all.some((d) => d.label) };
  };
  const { id, namesHidden } = await pick();
  if (!id) {
    const stream = await open();
    if (!namesHidden) return stream;
    // First use in a browser: device names are readable only after access is allowed.
    const better = (await pick()).id;
    if (!better || better === stream.getAudioTracks()[0]?.getSettings().deviceId) return stream;
    const next = await open(better).catch(() => null);
    if (next) stopStream(stream);
    return next || stream;
  }
  try {
    return await open(id);
  } catch (e: any) {
    if (e?.name === 'NotAllowedError') throw e; // access refused: the default would be too
    return open();
  }
}

export async function getWebcamStream(deviceId?: string): Promise<MediaStream> {
  return navigator.mediaDevices.getUserMedia({
    video: deviceId
      ? { deviceId: { exact: deviceId }, width: { ideal: 640 }, height: { ideal: 480 }, frameRate: { ideal: 24 } }
      : { width: { ideal: 640 }, height: { ideal: 480 }, frameRate: { ideal: 24 } },
    audio: false,
  });
}

// Screen (+ system audio where supported). Electron main returns audio:'loopback'.
export async function getScreenStream(withSystemAudio = true): Promise<MediaStream> {
  const md: any = navigator.mediaDevices;
  if (!md || !md.getDisplayMedia) {
    throw new Error('SCREEN_CAPTURE_UNSUPPORTED');
  }
  return md.getDisplayMedia({
    // A bigger screen is sent smaller: more points than this only cost time on every computer.
    video: { frameRate: { ideal: 15, max: 15 }, width: { max: 1920 }, height: { max: 1080 } },
    audio: withSystemAudio,
  });
}

// Desktop app (EXE): capture the whole screen with no picker. Uses the
// main-process display-media handler first; if that fails, falls back to a
// desktopCapturer screen source via getUserMedia. In a plain browser the
// browser always shows its own picker (that can't be bypassed), so callers
// should only use this when isElectron() is true.
export async function getAutoScreenStream(withSystemAudio = true): Promise<MediaStream> {
  try {
    return await getScreenStream(withSystemAudio);
  } catch { /* fall through to desktopCapturer */ }
  const api = (window as any).electronAPI;
  if (!api?.getDesktopSources) throw new Error('SCREEN_CAPTURE_UNSUPPORTED');
  const sources = await api.getDesktopSources({ types: ['screen'] });
  const id = sources?.[0]?.id;
  if (!id) throw new Error('NO_SCREEN_SOURCE');
  const video = { mandatory: { chromeMediaSource: 'desktop', chromeMediaSourceId: id, maxWidth: 1920, maxHeight: 1080, maxFrameRate: 15 } };
  if (withSystemAudio) {
    try {
      return await navigator.mediaDevices.getUserMedia({ audio: { mandatory: { chromeMediaSource: 'desktop' } }, video } as any);
    } catch { /* no loopback audio on this PC - video only */ }
  }
  return navigator.mediaDevices.getUserMedia({ audio: false, video } as any);
}

export function isLiveStream(stream?: MediaStream | null): boolean {
  return Boolean(stream && stream.getVideoTracks().some((t) => t.readyState === 'live'));
}

export async function enumerate(kind: MediaDeviceKind): Promise<MediaDeviceInfo[]> {
  if (!navigator.mediaDevices?.enumerateDevices) return [];
  const list = await navigator.mediaDevices.enumerateDevices();
  return list.filter((d) => d.kind === kind);
}

export function combineStreams(...streams: Array<MediaStream | null | undefined>): MediaStream {
  const out = new MediaStream();
  streams.forEach((s) => s?.getTracks().forEach((t) => out.addTrack(t)));
  return out;
}

export function stopStream(stream?: MediaStream | null): void {
  stream?.getTracks().forEach((t) => {
    try { t.stop(); } catch { /* noop */ }
  });
}

export function isElectron(): boolean {
  return Boolean((window as any).electronAPI?.isElectron);
}


// Mix several audio tracks (e.g. microphone + system/desktop audio) into ONE
// track so a single WebRTC audio sender carries both the teacher's voice and
// whatever file/video is playing on their desktop.
export interface MixedAudio {
  track: MediaStreamTrack;
  /** Volume (0..1) of one input, by its index in the tracks passed in. */
  setGain: (index: number, gain: number) => void;
  /** Swap one input track (null = there was none yet) without interrupting the mix. */
  replaceInput: (oldTrack: MediaStreamTrack | null, newTrack: MediaStreamTrack) => void;
  stop: () => void;
}

export interface MixOptions {
  /**
   * Echo guard. System ("loopback") audio records EVERYTHING the speakers play,
   * including the other person's voice in a call - sent back, they hear
   * themselves. While `duckBy` (the remote voice) is active, the input at
   * `duckIndex` is silenced, so their voice never returns to them.
   */
  duckIndex?: number;
  duckBy?: MediaStream | null;
}

const DUCK_THRESHOLD = 0.012; // RMS of the remote voice that counts as speech
const DUCK_HOLD_S = 0.6;      // keep silenced this long after they stop (echo tail)

export function mixAudioTracks(tracks: MediaStreamTrack[], opts: MixOptions = {}): MixedAudio | null {
  if (tracks.length === 0) return null;
  const Ctx = (window.AudioContext || (window as any).webkitAudioContext) as typeof AudioContext;
  const ctx = new Ctx();
  const dest = ctx.createMediaStreamDestination();
  const nodes: AudioNode[] = [];
  const gains: Array<GainNode | null> = [];
  const inputs = new Map<MediaStreamTrack, { src: AudioNode; gain: GainNode }>();
  tracks.forEach((t, i) => {
    try {
      const src = ctx.createMediaStreamSource(new MediaStream([t]));
      const gain = ctx.createGain();
      src.connect(gain);
      let out: AudioNode = gain;
      if (i === opts.duckIndex) {
        const duck = ctx.createGain(); // driven by the echo guard below
        gain.connect(duck);
        out = duck;
        nodes.push(duck);
        startDucking(ctx, duck, opts.duckBy, nodes);
      }
      out.connect(dest);
      nodes.push(src, gain);
      gains[i] = gain;
      inputs.set(t, { src, gain });
    } catch { gains[i] = null; }
  });
  return {
    track: dest.stream.getAudioTracks()[0],
    setGain: (index, g) => {
      const node = gains[index];
      if (node) node.gain.setTargetAtTime(g, ctx.currentTime, 0.05);
    },
    replaceInput: (oldTrack, newTrack) => {
      try {
        const old = oldTrack ? inputs.get(oldTrack) : undefined;
        const src = ctx.createMediaStreamSource(new MediaStream([newTrack]));
        const gain = old?.gain ?? ctx.createGain();
        src.connect(gain);
        if (old) old.src.disconnect();
        else { gain.connect(dest); nodes.push(gain); }
        nodes.push(src);
        if (oldTrack) inputs.delete(oldTrack);
        inputs.set(newTrack, { src, gain });
      } catch (e) { console.warn('Could not switch microphone in the mix:', e); }
    },
    stop: () => {
      nodes.forEach((n) => { try { n.disconnect(); } catch { /* noop */ } });
      ctx.close().catch(() => {});
    },
  };
}

// Watches the remote voice and pulls `duck` to 0 while it is heard. Runs on the
// audio clock (ScriptProcessor), so it keeps working while the app is minimised
// during a screen share - timers would be throttled there.
function startDucking(ctx: AudioContext, duck: GainNode, remote: MediaStream | null | undefined, nodes: AudioNode[]): void {
  const remoteAudio = remote?.getAudioTracks().filter((t) => t.readyState === 'live') || [];
  if (remoteAudio.length === 0) return;
  try {
    const src = ctx.createMediaStreamSource(new MediaStream(remoteAudio));
    const analyser = ctx.createAnalyser();
    analyser.fftSize = 1024;
    const proc = ctx.createScriptProcessor(1024, 1, 1);
    const sink = ctx.createGain();
    sink.gain.value = 0; // the processor must reach the destination to run; keep it silent
    src.connect(analyser);
    analyser.connect(proc);
    proc.connect(sink);
    sink.connect(ctx.destination);
    nodes.push(src, analyser, proc, sink);

    const buf = new Float32Array(analyser.fftSize);
    let lastVoiceAt = -Infinity;
    let ducked = false;
    proc.onaudioprocess = () => {
      analyser.getFloatTimeDomainData(buf);
      let sum = 0;
      for (let i = 0; i < buf.length; i++) sum += buf[i] * buf[i];
      const now = ctx.currentTime;
      if (Math.sqrt(sum / buf.length) > DUCK_THRESHOLD) lastVoiceAt = now;
      const shouldDuck = now - lastVoiceAt < DUCK_HOLD_S;
      if (shouldDuck === ducked) return;
      ducked = shouldDuck;
      // Fast down (before the echo comes back through the speakers), gentle up.
      duck.gain.setTargetAtTime(shouldDuck ? 0 : 1, now, shouldDuck ? 0.005 : 0.12);
    };
  } catch { /* no echo guard on this PC: mixing still works */ }
}
