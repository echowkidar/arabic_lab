// Records a whole call or lecture into one WebM file, like a meeting recording: the shared screen
// (or the camera) as the big picture, the cameras in the corner, and both voices.
import { withDuration } from './mediaDuration';
import { uploadRecording } from './api';
import { isElectron } from './mediaCapture';

export interface CallRecorderInputs {
  /** Voices (and shared desktop sound) to mix. */
  audio: Array<MediaStreamTrack | null | undefined>;
  /** Shared screen, if any: becomes the big picture. */
  screen: MediaStream | null;
  /** Cameras that are on. The first one is the big picture while no screen is shared. */
  cams: MediaStream[];
  /** Written on the picture while there is nothing to show (voice call). */
  label: string;
}

export interface CallRecording {
  stop: () => Promise<{ blob: Blob; durationSec: number }>;
}

const W = 1280;
const H = 720;
const FRAME_S = 1 / 15;
const VIDEO_BPS = 900_000;
// The server takes files up to 500 MB (about 70 minutes): save before that.
const MAX_BYTES = 450 * 1024 * 1024;

// Closing or reloading the page would throw a recording away: the browser asks first. The desktop
// app cannot ask, and does not need to: closing its window leaves it running.
let unsaved = 0;
const askFirst = (e: BeforeUnloadEvent) => { e.preventDefault(); e.returnValue = ''; };
function countUnsaved(by: 1 | -1) {
  unsaved += by;
  if (unsaved > 0 && !isElectron()) window.addEventListener('beforeunload', askFirst);
  else window.removeEventListener('beforeunload', askFirst);
}

/** Keeps exactly these voices connected to `out`. Returns how many there are. */
export function followVoices(ctx: AudioContext, out: AudioNode) {
  const voices = new Map<MediaStreamTrack, AudioNode>();
  return (tracks: Array<MediaStreamTrack | null | undefined>): number => {
    const live = new Set(tracks.filter((t): t is MediaStreamTrack => t?.readyState === 'live'));
    voices.forEach((node, t) => { if (!live.has(t)) { node.disconnect(); voices.delete(t); } });
    live.forEach((t) => {
      if (voices.has(t)) return;
      const node = ctx.createMediaStreamSource(new MediaStream([t]));
      node.connect(out);
      voices.set(t, node);
    });
    return voices.size;
  };
}

/**
 * `getInputs` is asked for every picture, so a screen share, a camera switched off or
 * another microphone during the call end up in the recording by themselves.
 * `onFull`: the file has reached its largest size, stop and save now.
 */
export function startCallRecording(getInputs: () => CallRecorderInputs, onFull: () => void): CallRecording {
  const canvas = document.createElement('canvas');
  canvas.width = W;
  canvas.height = H;
  const g = canvas.getContext('2d', { alpha: false })!;

  const ctx = new AudioContext();
  void ctx.resume();
  const dest = ctx.createMediaStreamDestination();

  const syncAudio = followVoices(ctx, dest);

  const players = new Map<MediaStream, HTMLVideoElement>();
  const syncVideo = (streams: MediaStream[]) => {
    players.forEach((v, s) => { if (!streams.includes(s)) { v.srcObject = null; players.delete(s); } });
    streams.forEach((s) => {
      if (players.has(s)) return;
      const v = document.createElement('video');
      v.muted = true;
      v.playsInline = true;
      v.srcObject = s;
      v.play().catch(() => {});
      players.set(s, v);
    });
  };

  /** The whole picture inside the box (contain), or the box filled (cover). */
  const paint = (v: HTMLVideoElement, x: number, y: number, w: number, h: number, cover: boolean) => {
    const k = (cover ? Math.max : Math.min)(w / v.videoWidth, h / v.videoHeight);
    const dw = v.videoWidth * k;
    const dh = v.videoHeight * k;
    g.save();
    g.beginPath();
    g.rect(x, y, w, h);
    g.clip();
    g.drawImage(v, x + (w - dw) / 2, y + (h - dh) / 2, dw, dh);
    g.restore();
  };

  const draw = () => {
    const { audio, screen, cams, label } = getInputs();
    syncAudio(audio);
    const streams = screen ? [screen, ...cams] : cams;
    syncVideo(streams);
    const ready = streams.map((s) => players.get(s)!).filter((v) => v.videoWidth > 0);

    g.fillStyle = '#0b0f12';
    g.fillRect(0, 0, W, H);
    const [big, ...small] = ready;
    if (big) paint(big, 0, 0, W, H, false);
    else {
      g.fillStyle = '#e2e8f0';
      g.font = '600 40px "Segoe UI", sans-serif';
      g.textAlign = 'center';
      g.fillText(label, W / 2, H / 2, W - 80);
    }
    small.forEach((v, i) => {
      const w = 256, h = 192, m = 20;
      const x = W - m - w - i * (w + 12);
      const y = H - m - h;
      g.fillStyle = '#ffffff';
      g.fillRect(x - 2, y - 2, w + 4, h + 4);
      paint(v, x, y, w, h, true);
    });
  };

  // Pictures follow the audio clock: page timers slow down while the app is minimised,
  // which is exactly what happens when the professor shares another program.
  const clock = ctx.createScriptProcessor(1024, 1, 1);
  let lastFrame = -1;
  clock.onaudioprocess = () => {
    if (ctx.currentTime - lastFrame < FRAME_S) return;
    lastFrame = ctx.currentTime;
    draw();
  };
  const silent = ctx.createGain();
  silent.gain.value = 0;
  clock.connect(silent);
  silent.connect(ctx.destination);
  silent.connect(dest); // the sound goes on, as silence, while there is no voice: no hole in the file
  const close = () => {
    clock.onaudioprocess = null;
    clock.disconnect();
    syncAudio([]);
    syncVideo([]);
    void ctx.close();
  };

  try {
    draw();
    const picture = canvas.captureStream(15);
    const out = new MediaStream([...picture.getVideoTracks(), ...dest.stream.getAudioTracks()]);
    const wanted = 'video/webm;codecs=vp8,opus';
    const mr = new MediaRecorder(out, {
      mimeType: MediaRecorder.isTypeSupported(wanted) ? wanted : 'video/webm',
      videoBitsPerSecond: VIDEO_BPS,
      audioBitsPerSecond: 64_000,
    });
    const chunks: Blob[] = [];
    let bytes = 0;
    mr.ondataavailable = (e) => {
      if (!e.data?.size) return;
      chunks.push(e.data);
      const before = bytes;
      bytes += e.data.size;
      if (before < MAX_BYTES && bytes >= MAX_BYTES) onFull();
    };
    const startedAt = performance.now();
    mr.start(1000);
    countUnsaved(1);

    return {
      stop: () => new Promise((resolve) => {
        const ms = performance.now() - startedAt;
        const finish = () => {
          close();
          picture.getTracks().forEach((t) => t.stop());
          void withDuration(new Blob(chunks, { type: 'video/webm' }), ms)
            .then((blob) => resolve({ blob, durationSec: Math.max(1, Math.round(ms / 1000)) }));
        };
        if (mr.state === 'inactive') finish();
        else { mr.onstop = finish; mr.stop(); }
      }),
    };
  } catch (e) {
    close();
    throw e;
  }
}

export function downloadBlob(blob: Blob, name: string) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = name;
  a.click();
  window.setTimeout(() => URL.revokeObjectURL(url), 10 * 60 * 1000);
}

/** Puts the file into Recordings. If that fails it is saved on this computer, so a lesson is never lost. */
export async function saveCallRecording(rec: { blob: Blob; durationSec: number }, title: string, cabinNumber?: number): Promise<boolean> {
  const name = `${cabinNumber ? `call_cabin_${String(cabinNumber).padStart(2, '0')}` : 'recording'}_${Date.now()}.webm`;
  try {
    const fd = new FormData();
    fd.append('video', rec.blob, name);
    fd.append('title', title);
    fd.append('durationSec', String(rec.durationSec));
    if (cabinNumber) fd.append('cabinNumber', String(cabinNumber));
    await uploadRecording(fd);
    return true;
  } catch (e) {
    console.error('Call recording upload failed:', e);
    downloadBlob(rec.blob, name);
    return false;
  } finally {
    countUnsaved(-1);
  }
}
