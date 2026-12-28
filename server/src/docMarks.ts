// The professor's marks on a document: checked here, and kept in a file next to the media, so
// they are still there when the document is opened again.
import fs from 'fs';
import path from 'path';
import { mediaDir } from './controllers/media.controller.js';

export interface DocMarks { marks: Record<string, unknown>[]; scale: number }
export const NO_MARKS: DocMarks = { marks: [], scale: 1 };

const MAX_MARKS = 2000;
const MAX_NUMBERS = 6000; // points of one stroke, or rectangles of one highlight
const SAVE_MS = 1000;
const SHAPES = ['line', 'arrow', 'rect', 'ellipse'];

const isNum = (x: unknown): x is number => typeof x === 'number' && Number.isFinite(x) && Math.abs(x) < 1e6;
const index = (x: unknown) => (isNum(x) && x >= 0 ? Math.round(x) : null);
const colour = (x: unknown) => (typeof x === 'string' && /^#[0-9a-f]{6}$/i.test(x) ? x : undefined);
const flag = (x: unknown) => (typeof x === 'boolean' ? x : undefined); // false matters: "not bold after all"
const between = (x: unknown, min: number, max: number, d: number) => (isNum(x) ? Math.min(max, Math.max(min, x)) : d);
const numbers = (x: unknown) => (Array.isArray(x) && x.length <= MAX_NUMBERS && x.every(isNum) ? x as number[] : null);

/** Only known fields with sane values pass; anything else is refused. */
export function cleanMark(m: any): Record<string, unknown> | null {
  if (!m || typeof m.id !== 'string' || !/^[\w-]{1,40}$/.test(m.id)) return null;
  const a = index(m.a);
  if (a === null) return null;
  const base = { id: m.id, k: m.k, a };
  const style = { hl: colour(m.hl), color: colour(m.color), line: flag(m.line) };
  if (m.k === 'text') {
    const o = index(m.o), b = index(m.b), p = index(m.p);
    if (o === null || b === null || p === null || b < a) return null;
    return {
      ...base, o, b, p, ...style, bold: flag(m.bold), clear: m.clear === true || undefined,
      size: isNum(m.size) ? between(m.size, 0.5, 4, 1) : undefined,
    };
  }
  if (m.k === 'quads') {
    const rects = numbers(m.rects);
    return rects && rects.length >= 4 && rects.length % 4 === 0 ? { ...base, rects, ...style } : null;
  }
  const color = colour(m.color);
  if (!color) return null;
  if (m.k === 'ink') {
    const pts = numbers(m.pts);
    return pts && pts.length >= 2 && pts.length % 2 === 0
      ? { ...base, pts, color, w: between(m.w, 0.5, 60, 3), marker: m.marker === true || undefined } : null;
  }
  if (m.k === 'shape') {
    const pts = numbers(m.pts);
    return pts?.length === 4 && SHAPES.includes(m.shape) ? { ...base, shape: m.shape, pts, color, w: between(m.w, 0.5, 60, 3) } : null;
  }
  if (m.k === 'note') {
    const text = typeof m.text === 'string' ? m.text.slice(0, 1000) : '';
    return text.trim() && isNum(m.x) && isNum(m.y) ? { ...base, x: m.x, y: m.y, text, color, size: between(m.size, 8, 80, 18) } : null;
  }
  return null;
}

const cleanList = (list: unknown) => (Array.isArray(list) ? list.slice(0, MAX_MARKS).map(cleanMark).filter((m) => m !== null) : []);
export const cleanMarks = (d: any): DocMarks => ({ marks: cleanList(d?.marks), scale: between(d?.scale, 0.5, 3, 1) });

/** One change by the professor: `set` replaces everything, otherwise `remove` first, then `add`. */
export interface MarksChange { set?: unknown[]; add?: unknown[]; remove?: unknown[]; scale?: number }
export function applyChange(now: DocMarks, c: MarksChange): { next: DocMarks; change: MarksChange } {
  const change: MarksChange = {};
  let marks = now.marks;
  if (Array.isArray(c.set)) marks = change.set = cleanList(c.set);
  else {
    if (Array.isArray(c.remove)) {
      const gone = new Set<unknown>(c.remove.filter((x) => typeof x === 'string'));
      change.remove = [...gone];
      marks = marks.filter((m) => !gone.has(m.id));
    }
    if (Array.isArray(c.add)) {
      const add = cleanList(c.add).slice(0, Math.max(0, MAX_MARKS - marks.length));
      change.add = add;
      marks = [...marks, ...add];
    }
  }
  const scale = isNum(c.scale) ? (change.scale = between(c.scale, 0.5, 3, 1)) : now.scale;
  return { next: { marks, scale }, change };
}

// ---- Files ----
const fileOf = (mediaId: string) => path.join(mediaDir, 'marks', `${mediaId.replace(/[^\w-]/g, '')}.json`);
const waiting = new Map<string, { data: DocMarks; timer: NodeJS.Timeout }>();

export async function loadMarks(mediaId: string): Promise<DocMarks> {
  const unsaved = waiting.get(mediaId);
  if (unsaved) return unsaved.data;
  try {
    return cleanMarks(JSON.parse(await fs.promises.readFile(fileOf(mediaId), 'utf8')));
  } catch (e: any) {
    if (e?.code !== 'ENOENT') console.warn('Document marks could not be read:', e?.message);
    return NO_MARKS;
  }
}

function write(mediaId: string) {
  const job = waiting.get(mediaId);
  if (!job) return;
  clearTimeout(job.timer);
  waiting.delete(mediaId);
  const file = fileOf(mediaId);
  try {
    if (job.data.marks.length === 0 && job.data.scale === 1) { fs.rmSync(file, { force: true }); return; }
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(`${file}.tmp`, JSON.stringify(job.data));
    fs.renameSync(`${file}.tmp`, file); // never leaves a half-written file
  } catch (e: any) { console.warn('Document marks could not be saved:', e?.message); }
}

/** Saved a moment later, so quick changes are written once. */
export function saveMarks(mediaId: string, data: DocMarks) {
  clearTimeout(waiting.get(mediaId)?.timer);
  waiting.set(mediaId, { data, timer: setTimeout(() => write(mediaId), SAVE_MS) });
}

export function deleteMarks(mediaId: string) {
  clearTimeout(waiting.get(mediaId)?.timer);
  waiting.delete(mediaId);
  try { fs.rmSync(fileOf(mediaId), { force: true }); } catch { /* noop */ }
}

// A restart (new version) must not lose the last second of marks.
for (const signal of ['SIGTERM', 'SIGINT'] as const) {
  process.once(signal, () => { [...waiting.keys()].forEach(write); process.exit(0); });
}
