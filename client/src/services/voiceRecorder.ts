// Student side: records both voices of a call when the professor starts the Voice Recorder, and
// keeps the file on the student's own computer. MP3, because every Windows can play it.
import { Mp3Encoder } from '@breezystack/lamejs';
import { downloadBlob, followVoices } from './callRecorder';
import { isElectron } from './mediaCapture';
import type { ActiveRecording } from './recorder';

const MP3_RATES = [32000, 44100, 48000];
const KBPS = 64; // about 28 MB an hour

export interface VoiceRecording extends ActiveRecording {
  /** What is being recorded, for the sound wave on screen. */
  sound: MediaStream;
}

/**
 * `getVoices` is asked all the time, so another microphone during the call ends up in the
 * recording by itself. While it returns nothing (call on hold) nothing is recorded.
 * `onRunning`: sound has really arrived.
 */
export function startVoiceRecording(getVoices: () => Array<MediaStreamTrack | null | undefined>, onRunning: () => void): VoiceRecording {
  let ctx = new AudioContext();
  if (!MP3_RATES.includes(ctx.sampleRate)) {
    void ctx.close();
    ctx = new AudioContext({ sampleRate: 44100 });
  }
  void ctx.resume();
  const encoder = new Mp3Encoder(1, ctx.sampleRate, KBPS);
  const parts: BlobPart[] = [];
  const keep = (mp3: Uint8Array) => { if (mp3.length > 0) parts.push(new Uint8Array(mp3)); };

  // Runs on the audio clock, so it goes on while the app is minimised.
  const tap = ctx.createScriptProcessor(4096, 1, 1);
  const mix = ctx.createGain();
  const wave = ctx.createMediaStreamDestination();
  mix.connect(tap);
  mix.connect(wave);
  const follow = followVoices(ctx, mix);
  let running = false;
  let paused = false;
  let samples = 0;
  tap.onaudioprocess = (e) => {
    if (follow(getVoices()) === 0 || paused) return;
    const sound = e.inputBuffer.getChannelData(0);
    const pcm = new Int16Array(sound.length);
    for (let i = 0; i < sound.length; i++) pcm[i] = Math.max(-1, Math.min(1, sound[i])) * 32767;
    keep(encoder.encodeBuffer(pcm));
    samples += pcm.length;
    if (!running) { running = true; onRunning(); }
  };
  tap.connect(ctx.destination); // must be connected to run; it puts out silence

  const end = () => {
    tap.onaudioprocess = null;
    tap.disconnect();
    follow([]);
    void ctx.close();
  };
  const elapsedMs = () => (samples / ctx.sampleRate) * 1000;
  return {
    sound: wave.stream,
    elapsedMs,
    pause: () => { paused = true; },
    resume: () => { paused = false; },
    cancel: end,
    stop: async () => {
      end(); // at once: the call may be closing its voices
      if (running) keep(encoder.flush());
      return { blob: new Blob(parts, { type: 'audio/mpeg' }), durationSec: Math.max(1, Math.round(elapsedMs() / 1000)) };
    },
  };
}

const two = (n: number) => String(n).padStart(2, '0');

/**
 * Puts the file into Downloads. 'ask': an older desktop app, where Windows asks the student
 * where to save it.
 */
export async function saveVoiceRecording(blob: Blob): Promise<'saved' | 'ask'> {
  const d = new Date();
  const name = `Call with professor ${d.getFullYear()}-${two(d.getMonth() + 1)}-${two(d.getDate())} ${two(d.getHours())}-${two(d.getMinutes())}.mp3`;
  const api = (window as unknown as { electronAPI?: { saveRecording?: (name: string, data: ArrayBuffer) => Promise<string> } }).electronAPI;
  if (api?.saveRecording) {
    try {
      await api.saveRecording(name, await blob.arrayBuffer());
      return 'saved';
    } catch (e) {
      console.error('Saving the recording in Downloads failed:', e);
    }
  }
  downloadBlob(blob, name);
  return isElectron() ? 'ask' : 'saved';
}
