// The professor's marks on a document. A mark is tied to a paragraph (Word, text) or a page
// (PDF) and measured in unscaled pixels, so it sits in the same place on every screen.

interface Look { hl?: string; color?: string; line?: boolean }
interface OnPlace { id: string; /** paragraph or page */ a: number }
/** Formatting of characters o in paragraph a up to p in paragraph b. Later marks win. */
export interface TextMark extends OnPlace, Look { k: 'text'; o: number; b: number; p: number; size?: number; bold?: boolean; clear?: boolean }
/** Marked words of a PDF page: x, y, width, height of each piece. */
export interface QuadsMark extends OnPlace, Look { k: 'quads'; rects: number[] }
export interface InkMark extends OnPlace { k: 'ink'; pts: number[]; color: string; w: number; marker?: boolean }
export type Shape = 'line' | 'arrow' | 'rect' | 'ellipse';
export interface ShapeMark extends OnPlace { k: 'shape'; shape: Shape; pts: number[]; color: string; w: number }
export interface NoteMark extends OnPlace { k: 'note'; x: number; y: number; text: string; color: string; size: number }
export type Mark = TextMark | QuadsMark | InkMark | ShapeMark | NoteMark;

/** All marks, and the text size of the whole document (1 = as in the file). */
export interface DocMarks { marks: Mark[]; scale: number }
export const NO_MARKS: DocMarks = { marks: [], scale: 1 };

/** The server keeps no more marks, and takes no bigger message when they are all sent again after a network drop. */
const MAX_MARKS = 2000, MAX_POINTS = 600_000;
export const tooMany = (marks: Mark[]) =>
  marks.length > MAX_MARKS || marks.reduce((n, m) => n + ('pts' in m ? m.pts.length : 0), 0) > MAX_POINTS;

export interface MarksChange { set?: Mark[]; add?: Mark[]; remove?: string[]; scale?: number }
export interface LivePointer { a: number; x: number; y: number }

export const markId = () => Math.random().toString(36).slice(2, 10) + Date.now().toString(36);

/** What has to be sent to turn `from` into `to`. */
export function changeBetween(from: DocMarks, to: DocMarks): MarksChange {
  const change: MarksChange = {};
  if (from.scale !== to.scale) change.scale = to.scale;
  if (from.marks === to.marks) return change;
  const kept = new Set(to.marks);
  const stay = from.marks.filter((m) => kept.has(m));
  // The order matters (later marks win), so a change in the middle sends everything.
  if (stay.every((m, i) => to.marks[i] === m)) {
    if (stay.length < from.marks.length) change.remove = from.marks.filter((m) => !kept.has(m)).map((m) => m.id);
    if (to.marks.length > stay.length) change.add = to.marks.slice(stay.length);
  } else change.set = to.marks;
  return change;
}

export function applyChange(now: DocMarks, c: MarksChange): DocMarks {
  let marks = c.set || now.marks;
  if (c.remove?.length) { const gone = new Set(c.remove); marks = marks.filter((m) => !gone.has(m.id)); }
  if (c.add?.length) marks = [...marks, ...c.add];
  return { marks, scale: c.scale ?? now.scale };
}

// ---- Formatting real text (Word and text files) ----

type TextStyle = Omit<TextMark, 'id' | 'k' | 'a' | 'o' | 'b' | 'p'> & { ids: string[] };

/** The formatting that ends up on one character. */
export function styleAt(marks: Mark[], para: number, at: number): TextStyle {
  let s: TextStyle = { ids: [] };
  for (const m of marks) {
    if (m.k !== 'text' || para < m.a || para > m.b) continue;
    if ((para === m.a && at < m.o) || (para === m.b && at >= m.p)) continue;
    if (m.clear) { s = { ids: [] }; continue; }
    s = {
      hl: m.hl ?? s.hl, color: m.color ?? s.color, size: m.size ?? s.size,
      bold: m.bold ?? s.bold, line: m.line ?? s.line, ids: [...s.ids, m.id],
    };
  }
  return s;
}

export const SIZE_VAR = '--doc-text';

function formatParagraph(el: HTMLElement, para: number, marks: Mark[], everywhere: boolean) {
  el.querySelectorAll('span[data-marks]').forEach((s) => s.replaceWith(...s.childNodes));
  el.normalize();
  const mine = marks.filter((m): m is TextMark => m.k === 'text' && para >= m.a && para <= m.b);
  if (mine.length === 0 && !everywhere) return;
  const cuts = new Set<number>();
  for (const m of mine) { if (m.a === para) cuts.add(m.o); if (m.b === para) cuts.add(m.p); }
  const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
  const texts: Text[] = [];
  while (walker.nextNode()) texts.push(walker.currentNode as Text);
  let start = 0;
  for (const whole of texts) {
    const end = start + whole.length;
    const points = [...cuts].filter((c) => c > start && c < end).sort((x, y) => x - y);
    let node = whole, from = start;
    for (const point of [...points, end]) {
      const rest = point < end ? node.splitText(point - from) : null;
      const s = styleAt(mine, para, from);
      if (node.length && (s.ids.length || everywhere)) {
        const span = document.createElement('span');
        span.dataset.marks = s.ids.join(' ');
        if (s.hl) { span.style.backgroundColor = s.hl; if (!s.color) span.style.color = '#111'; }
        if (s.color) span.style.color = s.color;
        if (s.bold) span.style.fontWeight = '700';
        if (s.line) { span.style.textDecoration = 'underline'; span.style.textDecorationThickness = '2px'; span.style.textUnderlineOffset = '3px'; }
        if (s.size || everywhere) { span.style.fontSize = `calc(var(${SIZE_VAR}, 1) * ${s.size ?? 1}em)`; span.style.lineHeight = '1.35'; }
        node.replaceWith(span);
        span.appendChild(node);
      }
      if (!rest) break;
      node = rest; from = point;
    }
    start = end;
  }
}

/** Bring the paragraphs from one state to the next; untouched ones are left alone. */
export function formatText(host: HTMLElement, paragraphs: HTMLElement[], before: DocMarks, after: DocMarks) {
  host.style.setProperty(SIZE_VAR, String(after.scale));
  const everywhere = after.scale !== 1;
  const dirty = new Set<number>();
  if (everywhere !== (before.scale !== 1)) paragraphs.forEach((_, i) => dirty.add(i));
  else {
    const old = new Set(before.marks), now = new Set(after.marks);
    for (const m of [...before.marks.filter((x) => !now.has(x)), ...after.marks.filter((x) => !old.has(x))]) {
      if (m.k === 'text') for (let i = m.a; i <= Math.min(m.b, paragraphs.length - 1); i++) dirty.add(i);
    }
  }
  dirty.forEach((i) => formatParagraph(paragraphs[i], i, after.marks, everywhere));
}

// ---- What the professor has selected ----
export interface TextRange { a: number; o: number; b: number; p: number }
export type Picked = { k: 'text'; range: TextRange } | { k: 'quads'; pages: Array<{ a: number; rects: number[] }> };

function currentRange(host: HTMLElement): Range | null {
  const sel = window.getSelection();
  if (!sel || sel.isCollapsed || sel.rangeCount === 0) return null;
  const range = sel.getRangeAt(0);
  return range.intersectsNode(host) && host.contains(range.commonAncestorContainer) ? range : null;
}

export function pickedText(host: HTMLElement, paragraphs: HTMLElement[]): Picked | null {
  const range = currentRange(host);
  if (!range) return null;
  const hit = paragraphs.map((el, i) => (range.intersectsNode(el) ? i : -1)).filter((i) => i >= 0);
  if (hit.length === 0) return null;
  const offset = (el: HTMLElement, node: Node, at: number, outside: number) => {
    if (!el.contains(node)) return outside;
    const r = document.createRange();
    r.selectNodeContents(el);
    r.setEnd(node, at);
    return r.toString().length;
  };
  const a = hit[0], b = hit[hit.length - 1];
  const o = offset(paragraphs[a], range.startContainer, range.startOffset, 0);
  const p = offset(paragraphs[b], range.endContainer, range.endOffset, paragraphs[b].textContent?.length || 0);
  return a === b && p <= o ? null : { k: 'text', range: { a, o, b, p } };
}

export function selectText(paragraphs: HTMLElement[], { a, o, b, p }: TextRange) {
  const find = (el: HTMLElement, at: number): [Node, number] => {
    const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
    let left = at, last: [Node, number] = [el, 0];
    while (walker.nextNode()) {
      const n = walker.currentNode as Text;
      if (left <= n.length) return [n, left];
      left -= n.length;
      last = [n, n.length];
    }
    return last;
  };
  window.getSelection()?.setBaseAndExtent(...find(paragraphs[a], o), ...find(paragraphs[b], p));
}

/** Selected words on PDF pages, as rectangles; pieces of one line are joined. */
export function pickedQuads(host: HTMLElement, pages: HTMLElement[]): Picked | null {
  const range = currentRange(host);
  if (!range) return null;
  const found: Array<{ a: number; rects: number[] }> = [];
  pages.forEach((page, a) => {
    if (!range.intersectsNode(page)) return;
    const box = page.getBoundingClientRect();
    const scale = box.width / page.offsetWidth;
    const lines: Array<{ x: number; y: number; r: number; b: number }> = [];
    const walker = document.createTreeWalker(page, NodeFilter.SHOW_TEXT);
    while (walker.nextNode()) {
      const n = walker.currentNode as Text;
      if (!range.intersectsNode(n) || !n.data.trim()) continue;
      const part = document.createRange();
      part.setStart(n, n === range.startContainer ? range.startOffset : 0);
      part.setEnd(n, n === range.endContainer ? range.endOffset : n.length);
      for (const q of part.getClientRects()) {
        if (q.width < 0.5) continue;
        const x = (q.left - box.left) / scale, y = (q.top - box.top) / scale;
        const r = x + q.width / scale, b = y + q.height / scale, h = b - y;
        const line = lines.find((l) => Math.abs((l.y + l.b) / 2 - (y + b) / 2) < h * 0.4 && x < l.r + h && r > l.x - h);
        if (line) { line.x = Math.min(line.x, x); line.y = Math.min(line.y, y); line.r = Math.max(line.r, r); line.b = Math.max(line.b, b); }
        else lines.push({ x, y, r, b });
      }
    }
    if (lines.length) found.push({ a, rects: lines.flatMap((l) => [l.x, l.y, l.r - l.x, l.b - l.y].map((v) => Math.round(v * 10) / 10)) });
  });
  return found.length ? { k: 'quads', pages: found } : null;
}
