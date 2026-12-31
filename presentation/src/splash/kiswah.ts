import type * as THREE from 'three';
import { canvas, fitText, texture, type Ctx } from './util';
import { BAQARA_125, BASMALA, FATH_27, IMRAN_96, NUR_35 } from './verses';

// The black cloth of the Kaaba, drawn three times over the same shapes: its colours, how it shines,
// and how far the gold thread stands out. Measures are metres from the lower left corner.
interface Inks { cloth: string; weave: string; seam: string; gold: (c: Ctx, y0: number, y1: number) => string | CanvasGradient; line: string; ground: string }
const COLOURS: Inks = {
  cloth: '#0b0b0e', weave: '#1d1c21', seam: '#040405', line: '#d9a441', ground: '#070708',
  gold: (c, y0, y1) => { const g = c.createLinearGradient(0, y0, 0, y1); g.addColorStop(0, '#f9e2a0'); g.addColorStop(0.45, '#e9b852'); g.addColorStop(0.72, '#cf9438'); g.addColorStop(1, '#f1cd7c'); return g; },
};
const SHINE: Inks = { cloth: 'rgb(0,205,0)', weave: 'rgb(0,118,0)', seam: 'rgb(0,230,0)', line: 'rgb(0,88,255)', ground: 'rgb(0,215,0)', gold: () => 'rgb(0,84,255)' };
const HEIGHT: Inks = { cloth: '#404040', weave: '#4a4a4a', seam: '#202020', line: '#e8e8e8', ground: '#383838', gold: () => '#ffffff' };

const PX = 250; // per metre

function leaf(c: Ctx, x: number, y: number, a: number, l: number, w: number) {
  c.save(); c.translate(x, y); c.rotate(a); c.beginPath(); c.moveTo(0, 0);
  c.bezierCurveTo(l * 0.3, -w, l * 0.75, -w * 0.7, l, 0); c.bezierCurveTo(l * 0.75, w * 0.35, l * 0.3, w * 0.5, 0, 0); c.fill(); c.restore();
}
/** Spiral vines with leaves, mirrored left and right, filling a rectangle. */
function vines(c: Ctx, x: number, y: number, w: number, h: number, cell: number, ink: string | CanvasGradient) {
  c.save(); c.beginPath(); c.rect(x, y, w, h); c.clip(); c.strokeStyle = c.fillStyle = ink; c.lineCap = 'round';
  const nx = Math.max(1, Math.round(w / cell / 2)) * 2, ny = Math.max(1, Math.round(h / cell)), cw = w / nx, ch = h / ny, r0 = Math.min(cw, ch) * 0.47;
  for (let i = 0; i < nx; i++) for (let j = 0; j < ny; j++) {
    const s = i < nx / 2 ? 1 : -1, up = (i + j) % 2 ? 1 : -1;
    c.save(); c.translate(x + (i + 0.5) * cw, y + (j + 0.5) * ch); c.scale(s, up); c.lineWidth = r0 * 0.1; c.beginPath();
    for (let k = 0; k <= 60; k++) { const a = (k / 60) * Math.PI * 3.3, r = r0 * (1 - k / 72); const px = Math.cos(a) * r, py = Math.sin(a) * r; if (k) c.lineTo(px, py); else c.moveTo(px, py); }
    c.stroke();
    for (let k = 0; k < 11; k++) { const a = (k / 11) * Math.PI * 3.1, r = r0 * (1 - ((k / 11) * 56) / 72); leaf(c, Math.cos(a) * r, Math.sin(a) * r, a + (k % 2 ? 0.7 : 2.3), r0 * 0.36, r0 * 0.15); }
    c.beginPath(); c.arc(0, 0, r0 * 0.15, 0, 7); c.fill(); c.restore();
  }
  c.restore();
}
function rosette(c: Ctx, x: number, y: number, r: number, ink: string | CanvasGradient, petals = 12) {
  c.save(); c.translate(x, y); c.fillStyle = c.strokeStyle = ink;
  for (let i = 0; i < petals; i++) { c.rotate((Math.PI * 2) / petals); leaf(c, r * 0.3, 0, 0, r * 0.7, r * 0.2); }
  c.beginPath(); c.arc(0, 0, r * 0.22, 0, 7); c.fill(); c.lineWidth = r * 0.07; c.beginPath(); c.arc(0, 0, r, 0, 7); c.stroke(); c.restore();
}
/** A long frame with pointed ends, for one line of writing. */
function cartouche(c: Ctx, x: number, y: number, w: number, h: number) {
  const e = h * 0.55; c.beginPath(); c.moveTo(x + e, y); c.lineTo(x + w - e, y);
  c.quadraticCurveTo(x + w - e * 0.35, y + h * 0.1, x + w - e * 0.4, y + h * 0.32); c.quadraticCurveTo(x + w - e * 0.1, y + h * 0.38, x + w, y + h / 2);
  c.quadraticCurveTo(x + w - e * 0.1, y + h * 0.62, x + w - e * 0.4, y + h * 0.68); c.quadraticCurveTo(x + w - e * 0.35, y + h * 0.9, x + w - e, y + h);
  c.lineTo(x + e, y + h); c.quadraticCurveTo(x + e * 0.35, y + h * 0.9, x + e * 0.4, y + h * 0.68); c.quadraticCurveTo(x + e * 0.1, y + h * 0.62, x, y + h / 2);
  c.quadraticCurveTo(x + e * 0.1, y + h * 0.38, x + e * 0.4, y + h * 0.32); c.quadraticCurveTo(x + e * 0.35, y + h * 0.1, x + e, y); c.closePath();
}
function writing(c: Ctx, ink: Inks, text: string, x: number, y: number, w: number, h: number, size: number) {
  c.fillStyle = ink.ground; c.strokeStyle = ink.gold(c, y, y + h); c.lineWidth = h * 0.05; cartouche(c, x, y, w, h); c.fill(); c.stroke();
  c.fillStyle = ink.gold(c, y, y + h); fitText(c, text, x + w / 2, y + h / 2, w - h * 1.1, h * size, 1.35);
}

/** The curtain over the door: 3.3 m wide. */
function curtain(c: Ctx, ink: Inks, x: number, top: number, w: number, h: number) {
  const g = (y0: number, y1: number) => ink.gold(c, y0, y1), b = 0.3 * PX, m = 0.08 * PX;
  c.fillStyle = ink.ground; c.fillRect(x, top, w, h);
  c.strokeStyle = g(top, top + h); c.lineWidth = 0.05 * PX; c.strokeRect(x, top, w, h); c.strokeRect(x + b, top + b, w - 2 * b, h - 2 * b);
  // border: rosettes on vines
  const n = 7, m2 = Math.round(h / (w / n));
  for (let i = 0; i <= n; i++) for (const y of [top + b / 2, top + h - b / 2]) rosette(c, x + b / 2 + ((w - b) * i) / n, y, b * 0.36, g(y - b / 2, y + b / 2), 10);
  for (let i = 1; i < m2; i++) for (const px of [x + b / 2, x + w - b / 2]) { const y = top + b / 2 + ((h - b) * i) / m2; rosette(c, px, y, b * 0.36, g(y - b / 2, y + b / 2), 10); }
  const ix = x + b + m, iw = w - 2 * (b + m); let y = top + b + m;
  const row = (height: number, draw: (y: number, hh: number) => void) => { const hh = height * PX; draw(y, hh); y += hh + m; };
  row(0.62, (yy, hh) => { vines(c, ix, yy, iw, hh, hh * 0.5, g(yy, yy + hh)); writing(c, ink, NUR_35, ix, yy + hh * 0.06, iw, hh * 0.88, 0.56); });
  row(0.56, (yy, hh) => { for (let i = 0; i < 4; i++) { const cx = ix + (iw * (i + 0.5)) / 4, cy = yy + hh / 2; rosette(c, cx, cy, hh * 0.49, g(yy, yy + hh), 24); c.fillStyle = ink.ground; c.beginPath(); c.arc(cx, cy, hh * 0.37, 0, 7); c.fill(); c.fillStyle = g(yy, yy + hh); fitText(c, 'الله', cx, cy, hh * 0.5, hh * 0.52, 1.2); } });
  row(0.55, (yy, hh) => writing(c, ink, FATH_27, ix, yy, iw, hh, 0.54));
  // two tall arches, the leaves of the door
  row(2.35, (yy, hh) => {
    vines(c, ix, yy, iw, hh, 0.32 * PX, g(yy, yy + hh));
    for (const s of [0, 1]) {
      const aw = iw / 2 - m, ax = ix + s * (iw / 2 + m / 2) + (s ? m / 2 : 0), spring = yy + hh * 0.3;
      c.beginPath(); c.moveTo(ax, yy + hh); c.lineTo(ax, spring); c.quadraticCurveTo(ax, yy + hh * 0.12, ax + aw / 2, yy + hh * 0.03); c.quadraticCurveTo(ax + aw, yy + hh * 0.12, ax + aw, spring); c.lineTo(ax + aw, yy + hh); c.closePath();
      c.fillStyle = ink.ground; c.fill(); c.strokeStyle = g(yy, yy + hh); c.lineWidth = 0.05 * PX; c.stroke();
      c.save(); c.clip(); vines(c, ax + 0.07 * PX, yy + hh * 0.36, aw - 0.14 * PX, hh * 0.6, 0.27 * PX, g(yy, yy + hh)); c.restore();
      rosette(c, ax + aw / 2, yy + hh * 0.23, aw * 0.23, g(yy, yy + hh * 0.4), 16);
    }
  });
  row(0.55, (yy, hh) => writing(c, ink, BASMALA, ix, yy, iw, hh, 0.56));
  const rest = top + h - b - m - y; if (rest > 10) for (const s of [0, 1]) { const ww = iw / 2 - m / 2; vines(c, ix + s * (iw / 2 + m / 2), y, ww, rest, 0.3 * PX, g(y, y + rest)); }
}

function cloth(c: Ctx, ink: Inks, w: number, h: number, band: string, door: boolean) {
  const W = w * PX, H = h * PX, Y = (m: number) => H - m * PX;
  c.fillStyle = ink.cloth; c.fillRect(0, 0, W, H);
  // woven in black on black: words of praise in zigzag rows
  c.fillStyle = ink.weave; c.strokeStyle = ink.weave;
  const step = 0.98 / 2, rise = 0.42;
  for (let r = -1; r < h / 0.62; r++) for (let i = -1; i < w / step + 1; i++) {
    const s = i % 2 ? 1 : -1, x = (i + 0.5) * step * PX, y = (r * 0.62 + 0.31) * PX;
    c.save(); c.translate(x, y); c.rotate(s * Math.atan2(rise, step)); const l = Math.hypot(rise, step) * PX;
    if (r % 2) { c.fillRect(-l / 2, -0.13 * PX, l, 0.022 * PX); c.fillRect(-l / 2, 0.11 * PX, l, 0.022 * PX); }
    fitText(c, r % 2 ? 'لا إله إلا الله محمد رسول الله' : 'سبحان الله وبحمده', 0, 0, l * 0.94, 0.17 * PX, 1.6); c.restore();
  }
  c.fillStyle = ink.seam; for (let x = 0.98; x < w; x += 0.98) c.fillRect(x * PX, 0, 2, H);
  // the golden belt
  const top = Y(9.75), bh = 1.15 * PX, g = ink.gold(c, top, top + bh);
  c.fillStyle = ink.ground; c.fillRect(0, top, W, bh); c.fillStyle = g;
  for (const y of [0, 0.028, 0.155, 1.15 - 0.17, 1.15 - 0.044, 1.15 - 0.016]) c.fillRect(0, top + y * PX, W, 0.016 * PX);
  for (const y of [0.1, 1.15 - 0.107]) for (let x = 0.07; x < w; x += 0.14) { c.save(); c.translate(x * PX, top + y * PX); c.rotate(Math.PI / 4); c.fillRect(-0.032 * PX, -0.032 * PX, 0.064 * PX, 0.064 * PX); c.restore(); }
  c.fillStyle = ink.gold(c, top + 0.2 * PX, top + 0.95 * PX); fitText(c, band, W / 2, top + bh * 0.5, W * 0.95, 0.53 * PX, 1.8);
  // pieces under the belt: writing in frames, and lamps
  const words = ['يا حي يا قيوم', 'يا رحمن يا رحيم', 'الحمد لله رب العالمين'], py = Y(8.35), ph = 0.6 * PX;
  const from = door ? 5.05 : 0.45, n = door ? 3 : 4, pw = (w - from - 0.45) / n;
  for (let i = 0; i < n; i++) {
    const x = from + i * pw; writing(c, ink, words[i % 3], (x + 0.05) * PX, py, (pw - 0.75) * PX, ph, 0.6);
    const lx = (x + pw - 0.33) * PX, ly = py + ph / 2; rosette(c, lx, ly, 0.27 * PX, ink.gold(c, py, py + ph), 16);
  }
  if (door) curtain(c, ink, 1.4 * PX, Y(8.45), 3.3 * PX, 6.3 * PX);
}

export interface ClothMaps { map: THREE.Texture; metalnessMap: THREE.Texture; roughnessMap: THREE.Texture; bumpMap: THREE.Texture }
export function kiswah(w: number, h: number, door: boolean): ClothMaps {
  const make = (ink: Inks, color: boolean) => texture(canvas(Math.round(w * PX), Math.round(h * PX), (c) => cloth(c, ink, w, h, door ? BAQARA_125 : IMRAN_96, door)), color);
  const shine = make(SHINE, false);
  return { map: make(COLOURS, true), metalnessMap: shine, roughnessMap: shine, bumpMap: make(HEIGHT, false) };
}
