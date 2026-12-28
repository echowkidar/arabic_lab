// Voice analysis for the sound waves: loudness and pitch (the melody of the voice) over
// time. Pure functions on samples, so the same code serves files, takes and the live mic.

export interface VoiceAnalysis {
  duration: number;
  /** Seconds between two pitch values. */
  hop: number;
  /** Pitch in Hz, 0 where there is no voice. */
  hz: Float32Array;
  /** Loudest sample (0..1) in each PEAK_HOP seconds. */
  peaks: Float32Array;
  maxPeak: number;
  /** The speaker's own middle pitch in Hz (0 = no voice found). Lines are drawn around it,
   *  so a low and a high voice can be compared by melody. */
  median: number;
}

export const PEAK_HOP = 0.01;
export const PITCH_HOP = 0.016;
/** Range of speaking and reciting voices. */
const MIN_HZ = 65;
const MAX_HZ = 520;
const WORK_RATE = 12000;     // enough for the highest voice here, and 16x less work than 48 kHz
const WINDOW_SEC = 0.032;
const YIN_THRESHOLD = 0.16;  // lower = stricter about what counts as a voiced sound
const YIN_GIVE_UP = 0.32;

export const semitones = (hz: number, base: number) => 12 * Math.log2(hz / base);

/** Average neighbouring samples down to about WORK_RATE. */
export function downsample(input: Float32Array, rate: number): { data: Float32Array; rate: number } {
  const step = Math.max(1, Math.floor(rate / WORK_RATE));
  if (step === 1) return { data: input, rate };
  const n = Math.floor(input.length / step);
  const data = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    let sum = 0;
    for (let k = i * step, end = k + step; k < end; k++) sum += input[k];
    data[i] = sum / step;
  }
  return { data, rate: rate / step };
}

/** Samples one pitch reading needs at this rate. */
export const pitchFrameSize = (rate: number) => Math.floor(rate * WINDOW_SEC) + Math.ceil(rate / MIN_HZ) + 2;

const diff = new Float32Array(1024);

/** Pitch in Hz at `start`, or 0 for silence, breath and unvoiced consonants (YIN method). */
export function detectPitch(x: Float32Array, start: number, rate: number, minRms: number): number {
  const win = Math.floor(rate * WINDOW_SEC);
  const maxLag = Math.min(diff.length - 2, Math.ceil(rate / MIN_HZ));
  const minLag = Math.max(2, Math.floor(rate / MAX_HZ));
  if (start < 0 || start + win + maxLag + 1 > x.length) return 0;

  let energy = 0;
  for (let i = start; i < start + win; i++) energy += x[i] * x[i];
  if (Math.sqrt(energy / win) < minRms) return 0;

  let running = 0;
  for (let lag = 1; lag <= maxLag + 1; lag++) {
    let sum = 0;
    for (let i = start, end = start + win; i < end; i++) { const d = x[i] - x[i + lag]; sum += d * d; }
    running += sum;
    diff[lag] = running > 0 ? (sum * lag) / running : 1;
  }

  // The first clear dip is the pitch; later ones are its multiples (an octave too low).
  let best = -1;
  for (let lag = minLag; lag <= maxLag; lag++) {
    if (diff[lag] < YIN_THRESHOLD) {
      while (lag < maxLag && diff[lag + 1] < diff[lag]) lag++;
      best = lag;
      break;
    }
  }
  if (best < 0) {
    let min = YIN_GIVE_UP;
    for (let lag = minLag; lag <= maxLag; lag++) if (diff[lag] < min) { min = diff[lag]; best = lag; }
    if (best < 0) return 0;
  }
  const a = diff[best - 1], b = diff[best], c = diff[best + 1];
  const bend = a - 2 * b + c;
  const hz = rate / (best + (bend > 0 ? (a - c) / (2 * bend) : 0));
  return hz >= MIN_HZ && hz <= MAX_HZ ? hz : 0;
}

function medianOf(values: number[]): number {
  if (values.length === 0) return 0;
  const s = values.slice().sort((p, q) => p - q);
  return s[s.length >> 1];
}

/** The middle pitch of the voiced part. */
export function medianPitch(hz: ArrayLike<number>): number {
  const voiced: number[] = [];
  for (let i = 0; i < hz.length; i++) if (hz[i] > 0) voiced.push(hz[i]);
  return medianOf(voiced);
}

/** Remove single wrong readings and blips too short to be a voice. */
function cleanUp(raw: Float32Array): Float32Array {
  const out = new Float32Array(raw.length);
  for (let i = 0; i < raw.length; i++) {
    if (raw[i] === 0) continue;
    const near: number[] = [];
    for (let k = Math.max(0, i - 2); k <= Math.min(raw.length - 1, i + 2); k++) if (raw[k] > 0) near.push(raw[k]);
    out[i] = near.length >= 3 ? medianOf(near) : 0;
  }
  for (let i = 0; i < out.length;) {
    if (out[i] === 0) { i++; continue; }
    let end = i;
    while (end < out.length && out[end] > 0) end++;
    if (end - i < 4) out.fill(0, i, end);
    i = end;
  }
  return out;
}

const breathe = () => new Promise<void>((r) => { window.setTimeout(r, 0); });

/** Analyse a whole recording. Works in short slices so weak lab PCs stay responsive. */
export async function analyzeVoice(buffer: AudioBuffer, isCancelled: () => boolean = () => false): Promise<VoiceAnalysis | null> {
  const { length, sampleRate, duration } = buffer;
  let mono = buffer.getChannelData(0);
  if (buffer.numberOfChannels > 1) {
    const right = buffer.getChannelData(1);
    const mix = new Float32Array(length);
    for (let i = 0; i < length; i++) mix[i] = (mono[i] + right[i]) / 2;
    mono = mix;
  }

  const per = sampleRate * PEAK_HOP;
  const peaks = new Float32Array(Math.ceil(length / per));
  let maxPeak = 0;
  for (let p = 0; p < peaks.length; p++) {
    let max = 0;
    for (let i = Math.floor(p * per), end = Math.min(length, Math.floor((p + 1) * per)); i < end; i += 2) {
      const v = Math.abs(mono[i]);
      if (v > max) max = v;
    }
    peaks[p] = max;
    if (max > maxPeak) maxPeak = max;
  }

  const { data, rate } = downsample(mono, sampleRate);
  const minRms = Math.max(0.004, maxPeak * 0.035);
  const raw = new Float32Array(Math.max(0, Math.floor(duration / PITCH_HOP)));
  const half = pitchFrameSize(rate) / 2;
  let sliceEnd = performance.now() + 10;
  for (let i = 0; i < raw.length; i++) {
    raw[i] = detectPitch(data, Math.round(i * PITCH_HOP * rate - half), rate, minRms);
    if ((i & 15) === 0 && performance.now() > sliceEnd) {
      await breathe();
      if (isCancelled()) return null;
      sliceEnd = performance.now() + 10;
    }
  }
  const hz = cleanUp(raw);
  return { duration, hop: PITCH_HOP, hz, peaks, maxPeak, median: medianPitch(hz) };
}

// ---- Comparing a student's take with the professor ----

export interface VoiceMatch {
  /** 100 = same melody, near 0 = no closer than a voice on one flat note; null = too little voice in common. */
  percent: number | null;
  baseRef: number;
  baseTake: number;
}

const MIN_MOVEMENT = 1.5; // semitones: a nearly flat reference must not turn tiny differences into a low score
const at = (a: VoiceAnalysis, t: number) => (t < 0 ? 0 : a.hz[Math.round(t / a.hop)] || 0);

/** Compare melodies with the take starting `lag` seconds into the reference. Each voice is
 *  measured from its own middle pitch, so men, women and children can be compared. */
export function compareVoices(ref: VoiceAnalysis, take: VoiceAnalysis, lag: number): VoiceMatch {
  const pairs: Array<[number, number]> = [];
  for (let i = 0; i < take.hz.length; i++) {
    const h = take.hz[i];
    const r = h > 0 ? at(ref, lag + i * take.hop) : 0;
    if (r > 0) pairs.push([r, h]);
  }
  if (pairs.length < 20) return { percent: null, baseRef: ref.median, baseTake: take.median };
  const baseRef = medianOf(pairs.map((p) => p[0]));
  const baseTake = medianOf(pairs.map((p) => p[1]));
  let apart = 0, movement = 0;
  for (const [r, h] of pairs) {
    const tone = semitones(r, baseRef);
    apart += Math.min(8, Math.abs(tone - semitones(h, baseTake)));
    movement += Math.abs(tone);
  }
  const score = 1 - apart / (1.25 * Math.max(movement, MIN_MOVEMENT * pairs.length));
  return { percent: Math.round(Math.max(0, score) * 100), baseRef, baseTake };
}

const ALIGN_STEP = 0.05;

function coarse(a: VoiceAnalysis) {
  const n = Math.max(1, Math.floor(a.duration / ALIGN_STEP));
  const loud = new Float32Array(n);
  const tone = new Float32Array(n); // semitones from the speaker's middle, NaN = no voice
  const perStep = Math.round(ALIGN_STEP / PEAK_HOP);
  let mean = 0;
  for (let i = 0; i < n; i++) {
    let max = 0;
    for (let k = i * perStep; k < (i + 1) * perStep && k < a.peaks.length; k++) if (a.peaks[k] > max) max = a.peaks[k];
    loud[i] = Math.sqrt(a.maxPeak > 0 ? max / a.maxPeak : 0);
    mean += loud[i];
    const h = at(a, (i + 0.5) * ALIGN_STEP);
    tone[i] = h > 0 && a.median > 0 ? Math.max(-12, Math.min(12, semitones(h, a.median))) : NaN;
  }
  mean /= n;
  for (let i = 0; i < n; i++) loud[i] -= mean;
  return { loud, tone, n };
}

/** Where in the reference the take fits best, in seconds. `hint` is where it was recorded on
 *  the timeline; it wins unless another place clearly fits better. */
export function alignTake(ref: VoiceAnalysis, take: VoiceAnalysis, hint: number): number {
  const r = coarse(ref), s = coarse(take);
  const from = -Math.floor(s.n * 0.4);
  const to = Math.max(0, r.n - Math.ceil(s.n * 0.6));
  const stride = Math.max(1, Math.floor(((to - from) * s.n) / 20_000_000)); // very long files: look at fewer points
  let best = hint, bestScore = -Infinity;
  const score = (lag: number) => {
    let dot = 0, rr = 0, ss = 0, tones = 0, off = 0;
    for (let i = 0; i < s.n; i += stride) {
      const y = s.loud[i];
      ss += y * y;
      const k = i + lag;
      if (k < 0 || k >= r.n) continue;
      const x = r.loud[k];
      dot += x * y; rr += x * x;
      const d = r.tone[k] - s.tone[i];
      if (d === d) { tones++; off += Math.min(6, Math.abs(d)); }
    }
    const loud = rr > 0 && ss > 0 ? dot / Math.sqrt(rr * ss) : 0;
    const voicedShare = tones * stride / s.n;
    const tone = tones > 4 ? (1 - off / tones / 3) * Math.min(1, voicedShare * 2.5) : 0;
    const away = lag * ALIGN_STEP - hint;
    return loud + 0.8 * tone + 0.15 * Math.exp(-(away * away) / 2);
  };
  for (let lag = from; lag <= to; lag++) {
    const v = score(lag);
    if (v > bestScore) { bestScore = v; best = lag * ALIGN_STEP; }
  }
  return best;
}
