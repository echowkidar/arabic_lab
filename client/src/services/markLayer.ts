// Draws the marks that lie over a document: drawings, notes, PDF highlights, the pointer.
import type { InkMark, LivePointer, Mark, ShapeMark } from './docMarks';

const NS = 'http://www.w3.org/2000/svg';
const COVER = 'position:absolute;inset:0;pointer-events:none';

function inkPath(pts: number[], x: number, y: number): string {
  if (pts.length < 4) return `M${pts[0] + x} ${pts[1] + y}h0.01`;
  let d = `M${pts[0] + x} ${pts[1] + y}`;
  for (let i = 2; i < pts.length - 2; i += 2) { // smooth: curve through the middle of each piece
    d += `Q${pts[i] + x} ${pts[i + 1] + y} ${(pts[i] + pts[i + 2]) / 2 + x} ${(pts[i + 1] + pts[i + 3]) / 2 + y}`;
  }
  return `${d}L${pts[pts.length - 2] + x} ${pts[pts.length - 1] + y}`;
}

function shapePath({ shape, pts, w }: ShapeMark, x: number, y: number): string {
  const [x1, y1, x2, y2] = [pts[0] + x, pts[1] + y, pts[2] + x, pts[3] + y];
  if (shape === 'rect') return `M${x1} ${y1}H${x2}V${y2}H${x1}Z`;
  if (shape === 'ellipse') {
    const rx = Math.abs(x2 - x1) / 2, ry = Math.abs(y2 - y1) / 2, cy = (y1 + y2) / 2, left = Math.min(x1, x2);
    return `M${left} ${cy}a${rx} ${ry} 0 1 0 ${rx * 2} 0a${rx} ${ry} 0 1 0 ${-rx * 2} 0`;
  }
  let d = `M${x1} ${y1}L${x2} ${y2}`;
  if (shape === 'arrow') {
    const turn = Math.atan2(y2 - y1, x2 - x1), head = 8 + w * 2.5;
    for (const side of [2.6, -2.6]) d += `M${x2} ${y2}L${x2 + head * Math.cos(turn + side)} ${y2 + head * Math.sin(turn + side)}`;
  }
  return d;
}

function distToLine(px: number, py: number, x1: number, y1: number, x2: number, y2: number) {
  const dx = x2 - x1, dy = y2 - y1, len = dx * dx + dy * dy;
  const k = len ? Math.max(0, Math.min(1, ((px - x1) * dx + (py - y1) * dy) / len)) : 0;
  return Math.hypot(px - x1 - k * dx, py - y1 - k * dy);
}

export class MarkLayer {
  private under = document.createElement('div');      // PDF highlights and coloured words
  private marker = document.createElementNS(NS, 'svg'); // see-through marker strokes
  private top = document.createElementNS(NS, 'svg');
  private notes = document.createElement('div');
  private dot = document.createElement('div');

  private host: HTMLElement;
  private anchors: HTMLElement[];

  constructor(host: HTMLElement, anchors: HTMLElement[]) {
    this.host = host;
    this.anchors = anchors;
    // No z-index on these: blending with the page below must stay possible.
    this.under.style.cssText = COVER;
    for (const s of [this.marker, this.top]) s.style.cssText = `${COVER};width:100%;height:100%;overflow:visible`;
    this.marker.style.mixBlendMode = 'multiply';
    this.notes.style.cssText = COVER;
    this.dot.style.cssText = 'position:absolute;pointer-events:none;width:18px;height:18px;margin:-9px 0 0 -9px;border-radius:50%;background:radial-gradient(#fff 10%,#ff1f3d 35%,rgba(255,31,61,.35) 65%,transparent);box-shadow:0 0 14px 5px rgba(255,31,61,.55);display:none';
    host.append(this.under, this.marker, this.top, this.notes, this.dot);
  }

  dispose() { for (const el of [this.under, this.marker, this.top, this.notes, this.dot]) el.remove(); }

  private get scale() { return this.host.getBoundingClientRect().width / this.host.offsetWidth || 1; }

  /** Top left corner of a paragraph or page, in unscaled pixels of the document. */
  private corner(a: number) {
    const el = this.anchors[Math.min(a, this.anchors.length - 1)];
    const r = el.getBoundingClientRect(), h = this.host.getBoundingClientRect(), s = this.scale;
    return { x: (r.left - h.left) / s, y: (r.top - h.top) / s };
  }

  /** Screen position → the paragraph or page there and the place in it. */
  locate(clientX: number, clientY: number, a = this.anchorAt(clientY)) {
    const r = this.anchors[a].getBoundingClientRect(), s = this.scale;
    const near = (v: number) => Math.round((v / s) * 10) / 10;
    return { a, x: near(clientX - r.left), y: near(clientY - r.top) };
  }

  private anchorAt(clientY: number) {
    let lo = 0, hi = this.anchors.length - 1;
    while (lo < hi) {
      const mid = (lo + hi + 1) >> 1;
      if (this.anchors[mid].getBoundingClientRect().top <= clientY) lo = mid; else hi = mid - 1;
    }
    return lo;
  }

  draw(marks: Mark[]) {
    this.under.replaceChildren(); this.notes.replaceChildren(); this.marker.replaceChildren(); this.top.replaceChildren();
    const corners = new Map<number, { x: number; y: number }>();
    for (const m of marks) {
      if (m.k === 'text') continue; // in the text itself
      let c = corners.get(m.a);
      if (!c) { c = this.corner(m.a); corners.set(m.a, c); }
      if (m.k === 'quads') {
        for (let i = 0; i < m.rects.length; i += 4) {
          const [x, y, w, h] = m.rects.slice(i, i + 4);
          const add = (css: string) => {
            const d = document.createElement('div');
            d.style.cssText = `position:absolute;left:${x + c!.x}px;top:${y + c!.y}px;width:${w}px;height:${h}px;${css}`;
            this.under.appendChild(d);
          };
          // On the page picture: "screen" turns black letters into the colour, "multiply" tints the paper.
          if (m.color) add(`background:${m.color};mix-blend-mode:screen`);
          if (m.hl) add(`background:${m.hl};mix-blend-mode:multiply;border-radius:2px`);
          if (m.line) add('border-bottom:2px solid #dc2626');
        }
      } else if (m.k === 'note') {
        const d = document.createElement('div');
        d.dir = 'auto';
        d.textContent = m.text;
        d.style.cssText = `position:absolute;left:${m.x + c.x}px;top:${m.y + c.y}px;max-width:320px;padding:4px 8px;border-radius:6px;background:#fffbe6;border:1.5px solid ${m.color};color:${m.color};font:600 ${m.size}px/1.4 system-ui,sans-serif;white-space:pre-wrap;overflow-wrap:anywhere;box-shadow:0 2px 8px rgba(0,0,0,.18)`;
        d.dataset.id = m.id;
        this.notes.appendChild(d);
      } else this.addPath(m, c);
    }
  }

  private addPath(m: InkMark | ShapeMark, c: { x: number; y: number }) {
    const path = document.createElementNS(NS, 'path');
    path.setAttribute('d', m.k === 'ink' ? inkPath(m.pts, c.x, c.y) : shapePath(m, c.x, c.y));
    path.setAttribute('fill', 'none');
    path.setAttribute('stroke', m.color);
    path.setAttribute('stroke-width', String(m.w));
    path.setAttribute('stroke-linecap', 'round');
    path.setAttribute('stroke-linejoin', 'round');
    (m.k === 'ink' && m.marker ? this.marker : this.top).appendChild(path);
    return path;
  }

  private draftPath: SVGPathElement | null = null;
  /** The line being drawn right now. */
  drawDraft(m: Mark | null) {
    this.draftPath?.remove();
    this.draftPath = m && (m.k === 'ink' || m.k === 'shape') ? this.addPath(m, this.corner(m.a)) : null;
  }

  point(p: LivePointer | null) {
    this.dot.style.display = p ? 'block' : 'none';
    if (!p) return;
    const c = this.corner(p.a), s = this.scale;
    this.dot.style.left = `${p.x + c.x}px`;
    this.dot.style.top = `${p.y + c.y}px`;
    this.dot.style.transform = `scale(${1 / s})`; // same size at every zoom
  }

  /** The newest mark at a screen position, for the eraser and for editing a note. */
  hit(marks: Mark[], clientX: number, clientY: number): Mark | null {
    const s = this.scale, h = this.host.getBoundingClientRect();
    const px = (clientX - h.left) / s, py = (clientY - h.top) / s, reach = 7 / s;
    for (let i = marks.length - 1; i >= 0; i--) {
      const m = marks[i];
      if (m.k === 'text') continue;
      if (m.k === 'note') {
        const r = this.notes.querySelector(`[data-id="${m.id}"]`)?.getBoundingClientRect();
        if (r && clientX >= r.left && clientX <= r.right && clientY >= r.top && clientY <= r.bottom) return m;
        continue;
      }
      const c = this.corner(m.a), x = px - c.x, y = py - c.y;
      if (m.k === 'quads') {
        for (let q = 0; q < m.rects.length; q += 4) {
          const [rx, ry, rw, rh] = m.rects.slice(q, q + 4);
          if (x >= rx && x <= rx + rw && y >= ry && y <= ry + rh) return m;
        }
        continue;
      }
      const near = m.w / 2 + reach;
      let line = m.pts;
      if (m.k === 'shape' && m.shape === 'rect') { const [a, b, d, e] = m.pts; line = [a, b, d, b, d, e, a, e, a, b]; }
      if (m.k === 'shape' && m.shape === 'ellipse') {
        const [a, b, d, e] = m.pts;
        line = Array.from({ length: 33 }, (_, k) => [(a + d) / 2 + ((d - a) / 2) * Math.cos((k * Math.PI) / 16), (b + e) / 2 + ((e - b) / 2) * Math.sin((k * Math.PI) / 16)]).flat();
      }
      if (line.length === 2 && Math.hypot(x - line[0], y - line[1]) <= near) return m;
      for (let k = 0; k + 3 < line.length; k += 2) if (distToLine(x, y, line[k], line[k + 1], line[k + 2], line[k + 3]) <= near) return m;
    }
    const el = document.elementFromPoint(clientX, clientY)?.closest<HTMLElement>('span[data-marks]');
    const last = el && this.host.contains(el) ? el.dataset.marks!.split(' ').pop() : '';
    return marks.find((m) => m.id === last) || null;
  }
}
