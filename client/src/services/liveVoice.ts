// Follows the microphone while it records and keeps the loudness and pitch heard so far.
import { detectPitch, downsample, medianPitch, pitchFrameSize } from './pitch';

const STEP_MS = 33; // ~30 readings a second: smooth, and light enough for weak lab PCs
const MIN_RMS = 0.008;

export interface LivePoint { t: number; peak: number; hz: number }

export class LiveVoice {
  readonly points: LivePoint[] = [];
  /** Middle pitch of the voice so far (0 = nothing voiced yet). */
  median = 0;
  private ctx: AudioContext | null = null;
  private src: MediaStreamAudioSourceNode | null = null;
  private timer: number | null = null;
  private elapsed = 0;
  private lastAt = 0;
  private paused = false;

  constructor(stream: MediaStream) {
    try {
      const AC = window.AudioContext || (window as any).webkitAudioContext;
      const ctx: AudioContext = new AC();
      this.ctx = ctx;
      if (ctx.state === 'suspended') void ctx.resume();
      this.src = ctx.createMediaStreamSource(stream);
      const analyser = ctx.createAnalyser();
      analyser.fftSize = 2 ** Math.ceil(Math.log2(ctx.sampleRate * 0.05)); // room for the lowest voice
      this.src.connect(analyser);
      const buf = new Float32Array(analyser.fftSize);
      const fresh = Math.min(buf.length, Math.ceil((ctx.sampleRate * STEP_MS) / 1000));
      this.lastAt = performance.now();
      this.timer = window.setInterval(() => {
        const now = performance.now();
        if (!this.paused) this.elapsed += (now - this.lastAt) / 1000;
        this.lastAt = now;
        if (this.paused) return;
        analyser.getFloatTimeDomainData(buf);
        let peak = 0;
        for (let i = buf.length - fresh; i < buf.length; i++) { const v = Math.abs(buf[i]); if (v > peak) peak = v; }
        const { data, rate } = downsample(buf, ctx.sampleRate);
        const hz = detectPitch(data, Math.max(0, data.length - pitchFrameSize(rate)), rate, MIN_RMS);
        this.points.push({ t: this.elapsed, peak, hz });
        if (hz > 0 && (this.median === 0 || this.points.length % 15 === 0)) {
          this.median = medianPitch(this.points.slice(-900).map((p) => p.hz));
        }
      }, STEP_MS);
    } catch (e) {
      console.warn('Live sound wave unavailable:', e); // recording itself goes on
    }
  }

  get time() { return this.elapsed; }

  setPaused(paused: boolean) { this.paused = paused; }

  stop() {
    if (this.timer) clearInterval(this.timer);
    this.timer = null;
    try { this.src?.disconnect(); } catch { /* noop */ }
    this.ctx?.close().catch(() => {});
    this.ctx = null;
  }
}
