// Shared canvas drawing: a sound wave with the pitch line on top of it.
import { PEAK_HOP, semitones, type VoiceAnalysis } from './pitch';
import type { LivePoint } from './liveVoice';

export type WaveTone = 'teacher' | 'student';
export const waveColors = (tone: WaveTone, theme: string) => {
  const light = theme === 'light';
  return tone === 'teacher'
    ? { bar: light ? 'rgba(217,119,6,0.38)' : 'rgba(251,191,36,0.34)', line: light ? '#b45309' : '#fbbf24' }
    : { bar: light ? 'rgba(5,150,105,0.36)' : 'rgba(52,211,153,0.32)', line: light ? '#047857' : '#34d399' };
};

/** Semitones shown above and below the speaker's middle pitch. */
const SPAN = 11;

/** Fit the canvas to its box and return a context in CSS pixels. */
export function prepareCanvas(c: HTMLCanvasElement, w: number, h: number): CanvasRenderingContext2D | null {
  const dpr = Math.min(window.devicePixelRatio || 1, 2, 8192 / Math.max(1, w));
  const pw = Math.max(1, Math.round(w * dpr)), ph = Math.round(h * dpr);
  if (c.width !== pw || c.height !== ph) { c.width = pw; c.height = ph; }
  const g = c.getContext('2d');
  if (!g) return null;
  g.setTransform(dpr, 0, 0, dpr, 0, 0);
  g.clearRect(0, 0, w, h);
  return g;
}

export const pitchY = (hz: number, base: number, top: number, h: number) =>
  top + h / 2 - (Math.max(-SPAN, Math.min(SPAN, semitones(hz, base))) / SPAN) * (h / 2 - 3);

interface Area { x: number; w: number; top: number; h: number }

/** The bars between t0 and t1 (seconds). */
export function drawBars(g: CanvasRenderingContext2D, a: VoiceAnalysis, t0: number, t1: number, area: Area, color: string) {
  const { x, w, top, h } = area;
  const mid = top + h / 2;
  const perPx = (t1 - t0) / w;
  const bar = 2, gap = 1;
  const max = Math.max(0.05, a.maxPeak);
  g.fillStyle = color;
  for (let px = 0; px < w; px += bar + gap) {
    const from = Math.floor((t0 + px * perPx) / PEAK_HOP);
    const to = Math.max(from + 1, Math.floor((t0 + (px + bar + gap) * perPx) / PEAK_HOP));
    if (to <= 0 || from >= a.peaks.length) continue;
    let p = 0;
    for (let i = Math.max(0, from); i < to && i < a.peaks.length; i++) if (a.peaks[i] > p) p = a.peaks[i];
    const len = Math.max(1, Math.sqrt(p / max) * (h - 2));
    g.fillRect(x + px, mid - len / 2, bar, len);
  }
}

/** The pitch line between t0 and t1; broken where there is no voice. */
export function drawPitch(g: CanvasRenderingContext2D, a: VoiceAnalysis, t0: number, t1: number, area: Area, color: string, base = a.median, width = 2.5) {
  if (!base) return;
  const { x, w, top, h } = area;
  const scale = w / (t1 - t0);
  g.strokeStyle = color; g.lineWidth = width; g.lineJoin = 'round'; g.lineCap = 'round';
  g.beginPath();
  let down = false;
  const stride = Math.max(1, Math.floor(1 / (a.hop * scale))); // at least a pixel apart
  for (let i = Math.max(0, Math.floor(t0 / a.hop)), end = Math.min(a.hz.length, Math.ceil(t1 / a.hop) + 1); i < end; i += stride) {
    if (a.hz[i] === 0) { down = false; continue; }
    const px = x + (i * a.hop - t0) * scale;
    const y = pitchY(a.hz[i], base, top, h);
    if (down) g.lineTo(px, y); else { g.moveTo(px, y); down = true; }
  }
  g.stroke();
}

/** What the microphone heard between t0 and t1. */
export function drawLive(g: CanvasRenderingContext2D, points: LivePoint[], median: number, t0: number, t1: number, area: Area, colors: { bar: string; line: string }) {
  const { x, w, top, h } = area;
  const scale = w / (t1 - t0);
  const mid = top + h / 2;
  let i = points.length;
  while (i > 0 && points[i - 1].t >= t0) i--;
  const first = i;
  let max = 0.12;
  for (let k = first; k < points.length; k++) if (points[k].peak > max) max = points[k].peak;
  g.fillStyle = colors.bar;
  let lastX = -10;
  for (let k = first; k < points.length; k++) {
    const px = x + (points[k].t - t0) * scale;
    if (px - lastX < 2.5) continue;
    lastX = px;
    const len = Math.max(1, Math.sqrt(points[k].peak / max) * (h - 2));
    g.fillRect(px, mid - len / 2, 2, len);
  }
  if (!median) return;
  g.strokeStyle = colors.line; g.lineWidth = 2.5; g.lineJoin = 'round'; g.lineCap = 'round';
  g.beginPath();
  let down = false;
  for (let k = first; k < points.length; k++) {
    const p = points[k];
    if (p.hz === 0) { down = false; continue; }
    const px = x + (p.t - t0) * scale, y = pitchY(p.hz, median, top, h);
    if (down) g.lineTo(px, y); else { g.moveTo(px, y); down = true; }
  }
  g.stroke();
}
