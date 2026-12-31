import { withDuration } from './mediaDuration';
// Framework-free multitrack engine on Web Audio (Practice Studio).
// One AudioContext; every track = AudioBuffer -> per-track GainNode -> master.
// The timeline clock is derived from ctx.currentTime, so all tracks (and a
// recording started at the same moment) stay sample-accurate relative to each other.

export interface EngineTrack {
  id: string;
  buffer: AudioBuffer | null;
  peaks: Float32Array | null;
  offset: number;
  volume: number;
  muted: boolean;
  solo: boolean;
  failed: boolean;
  gain: GainNode;
  source: AudioBufferSourceNode | null;
  /** Long files are streamed instead of decoded: a decoded hour would fill a lab PC's memory. */
  media: { el: HTMLAudioElement; duration: number; timer: number } | null;
}

const LONG_SEC = 10 * 60;

const PEAK_BUCKETS = 2000;
const LEAD_SEC = 0.03; // scheduling lead so every source starts on the same ctx tick

export function computePeaks(buf: AudioBuffer, buckets = PEAK_BUCKETS): Float32Array {
  const n = buf.length;
  const out = new Float32Array(buckets);
  const chans: Float32Array[] = [];
  for (let c = 0; c < Math.min(2, buf.numberOfChannels); c++) chans.push(buf.getChannelData(c));
  const per = n / buckets;
  for (let b = 0; b < buckets; b++) {
    const from = Math.floor(b * per);
    const to = Math.min(n, Math.floor((b + 1) * per));
    const stride = Math.max(1, Math.floor((to - from) / 64));
    let max = 0;
    for (const ch of chans) {
      for (let i = from; i < to; i += stride) {
        const v = ch[i] < 0 ? -ch[i] : ch[i];
        if (v > max) max = v;
      }
    }
    out[b] = max;
  }
  return out;
}

/** One part of a track played on its own. */
export interface ClipPlayer { time: () => number; stop: () => void }

export class MultitrackEngine {
  private ctx: AudioContext | null = null;
  private master: GainNode | null = null;
  private tracks = new Map<string, EngineTrack>();
  private playing = false;
  private freeRun = false;
  private loop = false;
  private startCtx = 0; // ctx time at which timeline position `startPos` sounds
  private startPos = 0;
  private pausedPos = 0;
  private endTimer: number | null = null;
  private only: string | null = null; // just this track is played
  private endPos = 0;
  private gen = 0;
  onEnded: (() => void) | null = null;

  private ensureCtx(): AudioContext {
    if (!this.ctx) {
      const AC = window.AudioContext || (window as any).webkitAudioContext;
      this.ctx = new AC();
      this.master = this.ctx.createGain();
      this.master.connect(this.ctx.destination);
    }
    return this.ctx;
  }

  // ---- tracks ----
  hasTrack(id: string) { return this.tracks.has(id); }
  getTrack(id: string) { return this.tracks.get(id); }
  getPeaks(id: string) { return this.tracks.get(id)?.peaks || null; }

  addTrack(id: string, opts: { offset?: number; volume?: number; muted?: boolean } = {}) {
    if (this.tracks.has(id)) return;
    const ctx = this.ensureCtx();
    const gain = ctx.createGain();
    gain.connect(this.master!);
    this.tracks.set(id, { id, buffer: null, peaks: null, offset: opts.offset || 0, volume: opts.volume ?? 1, muted: !!opts.muted, solo: false, failed: false, gain, source: null, media: null });
    this.applyGains();
  }

  setBuffer(id: string, buffer: AudioBuffer) {
    const t = this.tracks.get(id);
    if (!t) return;
    t.buffer = buffer;
    t.peaks = computePeaks(buffer);
    t.failed = false;
  }

  decode(ab: ArrayBuffer): Promise<AudioBuffer> {
    const ctx = this.ensureCtx();
    return new Promise((resolve, reject) => {
      // callback form works on every Chromium; the returned promise (if any) is swallowed
      const p: any = ctx.decodeAudioData(ab, resolve, (e) => reject(e || new Error('decode failed')));
      if (p && typeof p.catch === 'function') p.catch(() => {});
    });
  }

  private loadLong(id: string, url: string, durationSec: number): Promise<void> {
    return new Promise((resolve, reject) => {
      const el = new Audio();
      el.preload = 'auto';
      el.onerror = () => reject(new Error('The sound could not be loaded'));
      el.onloadedmetadata = () => {
        const t = this.tracks.get(id);
        if (t && this.ctx) {
          this.ctx.createMediaElementSource(el).connect(t.gain);
          t.media = { el, duration: Number.isFinite(el.duration) ? el.duration : durationSec, timer: 0 };
          t.failed = false;
        }
        resolve();
      };
      el.src = url;
    });
  }

  async loadTrack(id: string, url: string, durationSec = 0): Promise<void> {
    this.addTrack(id);
    try {
      if (durationSec > LONG_SEC) { await this.loadLong(id, url, durationSec); return; }
      const res = await fetch(url);
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const buf = await this.decode(await res.arrayBuffer());
      if (!this.tracks.has(id)) return; // removed while loading
      this.setBuffer(id, buf);
    } catch (e) {
      const t = this.tracks.get(id);
      if (t) t.failed = true;
      throw e;
    }
  }

  rekey(oldId: string, newId: string) {
    const t = this.tracks.get(oldId);
    if (!t) return;
    this.tracks.delete(oldId);
    t.id = newId;
    this.tracks.set(newId, t);
    if (this.only === oldId) this.only = newId;
  }

  removeTrack(id: string) {
    const t = this.tracks.get(id);
    if (!t) return;
    this.killSource(t);
    if (t.media) t.media.el.removeAttribute('src');
    try { t.gain.disconnect(); } catch { /* noop */ }
    this.tracks.delete(id);
    this.applyGains();
  }

  setOffset(id: string, sec: number) { const t = this.tracks.get(id); if (t) t.offset = Math.max(0, sec); }
  setVolume(id: string, v: number) { const t = this.tracks.get(id); if (t) { t.volume = v; this.applyGains(); } }
  setMuted(id: string, m: boolean) { const t = this.tracks.get(id); if (t) { t.muted = m; this.applyGains(); } }
  setSolo(id: string, s: boolean) { const t = this.tracks.get(id); if (t) { t.solo = s; this.applyGains(); } }

  private applyGains() {
    let anySolo = false;
    this.tracks.forEach((t) => { if (t.solo) anySolo = true; });
    this.tracks.forEach((t) => {
      const silent = this.only ? t.id !== this.only : t.muted || (anySolo && !t.solo);
      t.gain.gain.value = silent ? 0 : Math.max(0, Math.min(1.5, t.volume));
    });
  }

  getDuration(): number {
    let d = 0;
    this.tracks.forEach((t) => { d = Math.max(d, t.offset + this.lengthOf(t)); });
    return d;
  }

  private lengthOf(t: EngineTrack): number { return t.buffer?.duration ?? t.media?.duration ?? 0; }
  /** Length of one track in seconds, 0 while it is loading. */
  getLength(id: string): number { const t = this.tracks.get(id); return t ? this.lengthOf(t) : 0; }

  // ---- transport ----
  isPlaying() { return this.playing; }
  /** The track that is played on its own, if any. */
  getOnly() { return this.playing ? this.only : null; }
  setLoop(on: boolean) { this.loop = on; }

  getCurrentTime(): number {
    if (!this.playing || !this.ctx) return this.pausedPos;
    const t = this.startPos + Math.max(0, this.ctx.currentTime - this.startCtx);
    return this.freeRun ? t : Math.min(t, this.endPos);
  }

  private killSource(t: EngineTrack) {
    if (t.media) { clearTimeout(t.media.timer); t.media.el.pause(); }
    if (!t.source) return;
    t.source.onended = null;
    try { t.source.stop(); } catch { /* not started */ }
    try { t.source.disconnect(); } catch { /* noop */ }
    t.source = null;
  }

  private clearTimer() {
    if (this.endTimer) { clearTimeout(this.endTimer); this.endTimer = null; }
  }

  // freeRun: keep the clock running past the end (used while recording a new take)
  // only: play just this track, also when it is muted
  play(from?: number, freeRun = false, only: string | null = null) {
    const ctx = this.ensureCtx();
    if (ctx.state === 'suspended') void ctx.resume();
    const one = only ? this.tracks.get(only) : undefined;
    const first = one ? one.offset : 0;
    const end = one ? one.offset + this.lengthOf(one) : this.getDuration();
    let pos = from ?? this.pausedPos;
    if (!freeRun && (pos < first || pos >= end - 0.05)) pos = first;
    this.only = one ? one.id : null;
    this.endPos = end;
    this.applyGains();
    this.tracks.forEach((t) => this.killSource(t));
    this.clearTimer();
    const gen = ++this.gen;
    const t0 = ctx.currentTime + LEAD_SEC;
    this.tracks.forEach((t) => {
      if (one && t !== one) return;
      const rel = pos - t.offset; // where inside the buffer the playhead is
      if (t.media) {
        const m = t.media;
        if (rel >= m.duration) return;
        const begin = () => { m.el.currentTime = Math.max(0, rel); m.el.play().catch((e) => console.warn('Long track does not play:', e)); };
        if (rel >= 0) begin(); else m.timer = window.setTimeout(begin, -rel * 1000);
        return;
      }
      if (!t.buffer) return;
      if (rel >= t.buffer.duration) return;
      const src = ctx.createBufferSource();
      src.buffer = t.buffer;
      src.connect(t.gain);
      if (rel >= 0) src.start(t0, rel);
      else src.start(t0 + -rel, 0); // track starts later on the timeline
      t.source = src;
    });
    this.startCtx = t0;
    this.startPos = pos;
    this.freeRun = freeRun;
    this.playing = true;
    if (!freeRun) {
      const remain = Math.max(0, end - pos);
      this.endTimer = window.setTimeout(() => { if (gen === this.gen) this.handleEnd(); }, (remain + LEAD_SEC) * 1000 + 40);
    }
  }

  private handleEnd() {
    this.endTimer = null;
    if (!this.playing) return;
    const one = this.only ? this.tracks.get(this.only) : undefined;
    if (this.loop && this.getDuration() > 0.1) { this.play(one ? one.offset : 0, false, this.only); return; }
    this.tracks.forEach((t) => this.killSource(t));
    this.playing = false;
    // One track played to its end: back to its start, so a take recorded now lies under it.
    this.pausedPos = one ? one.offset : this.endPos;
    this.only = null;
    this.applyGains();
    this.onEnded?.();
  }

  pause() {
    if (!this.playing) return;
    this.pausedPos = this.getCurrentTime();
    this.playing = false;
    this.gen++;
    this.clearTimer();
    this.tracks.forEach((t) => this.killSource(t));
    this.only = null;
    this.applyGains();
  }

  stop() {
    this.pause();
    this.pausedPos = 0;
  }

  seek(sec: number) {
    const s = Math.max(0, sec);
    if (this.playing) this.play(s, this.freeRun, this.only);
    else this.pausedPos = s;
  }

  // ---- one part of one track, apart from the timeline (mute and solo do not matter) ----
  playClip(id: string, from: number, dur: number, onEnd: () => void): ClipPlayer | null {
    const buffer = this.tracks.get(id)?.buffer;
    if (!buffer) { onEnd(); return null; }
    const ctx = this.ensureCtx();
    if (ctx.state === 'suspended') void ctx.resume();
    const src = ctx.createBufferSource();
    src.buffer = buffer;
    src.connect(this.master!);
    const t0 = ctx.currentTime + LEAD_SEC;
    src.onended = () => { src.disconnect(); onEnd(); };
    src.start(t0, from, dur);
    return {
      time: () => Math.min(dur, Math.max(0, ctx.currentTime - t0)),
      stop: () => { src.onended = null; try { src.stop(); } catch { /* already over */ } src.disconnect(); },
    };
  }

  // ---- input level meter (shares the context; nothing is routed to the speakers) ----
  createMeter(stream: MediaStream): { read: () => number; dispose: () => void } {
    const ctx = this.ensureCtx();
    const src = ctx.createMediaStreamSource(stream);
    const an = ctx.createAnalyser();
    an.fftSize = 512;
    src.connect(an);
    const data = new Uint8Array(an.fftSize);
    return {
      read: () => {
        an.getByteTimeDomainData(data);
        let peak = 0;
        for (let i = 0; i < data.length; i++) { const v = Math.abs(data[i] - 128); if (v > peak) peak = v; }
        return Math.min(1, peak / 90);
      },
      dispose: () => { try { src.disconnect(); an.disconnect(); } catch { /* noop */ } },
    };
  }

  dispose() {
    this.pause();
    this.tracks.forEach((t) => { try { t.gain.disconnect(); } catch { /* noop */ } });
    this.tracks.clear();
    if (this.ctx) { this.ctx.close().catch(() => {}); this.ctx = null; this.master = null; }
  }
}

// ---- Take recorder (MediaRecorder); `started` resolves with performance.now() at the real start ----
export interface TakeRecorder {
  started: Promise<number>;
  pause: () => void;
  resume: () => void;
  /** Total time spent paused so far. */
  pausedMs: () => number;
  /** The sound recorded so far, while the recording goes on (or waits). */
  soFar: () => Promise<Blob>;
  stop: () => Promise<Blob>;
  cancel: () => void;
}

export function startTakeRecorder(stream: MediaStream): TakeRecorder {
  let mimeType = '';
  for (const m of ['audio/webm;codecs=opus', 'audio/webm', 'audio/ogg;codecs=opus']) {
    if (typeof MediaRecorder !== 'undefined' && MediaRecorder.isTypeSupported(m)) { mimeType = m; break; }
  }
  const audioOnly = new MediaStream(stream.getAudioTracks());
  const mr = mimeType ? new MediaRecorder(audioOnly, { mimeType, audioBitsPerSecond: 96000 }) : new MediaRecorder(audioOnly);
  const chunks: Blob[] = [];
  mr.ondataavailable = (e) => { if (e.data && e.data.size > 0) chunks.push(e.data); };
  let pausedMs = 0;
  let pausedAt = 0;
  const started = new Promise<number>((resolve) => { mr.onstart = () => resolve(performance.now()); });
  mr.start(1000);
  return {
    started,
    pause: () => {
      if (mr.state !== 'recording') return;
      mr.pause();
      pausedAt = performance.now();
    },
    resume: () => {
      if (mr.state !== 'paused') return;
      mr.resume();
      pausedMs += performance.now() - pausedAt;
      pausedAt = 0;
    },
    pausedMs: () => pausedMs + (pausedAt ? performance.now() - pausedAt : 0),
    soFar: () => new Promise<Blob>((resolve) => {
      if (mr.state !== 'inactive') mr.requestData();
      // A piece that was already on its way may arrive first: wait for the last one too.
      window.setTimeout(() => resolve(new Blob(chunks, { type: mr.mimeType || 'audio/webm' })), 80);
    }),
    stop: () => new Promise<Blob>((resolve) => {
      const endedAt = pausedAt || performance.now();
      const done = () => {
        const blob = new Blob(chunks, { type: mr.mimeType || 'audio/webm' });
        void started.then((t0) => withDuration(blob, endedAt - t0 - pausedMs)).then(resolve, () => resolve(blob));
      };
      if (mr.state === 'inactive') { done(); return; }
      mr.onstop = done;
      mr.stop();
    }),
    cancel: () => { mr.ondataavailable = null; if (mr.state !== 'inactive') mr.stop(); },
  };
}
