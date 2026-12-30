// Documents opened together: the professor scrolls and zooms, the students' screens follow.
import { useEffect, useState } from 'react';
import type { MediaItem } from '../types';
import { socket } from './socket';
import { applyChange, changeBetween, DocMarks, LivePointer, Mark, MarksChange, NO_MARKS, tooMany } from './docMarks';

/** Place in a document that means the same on every screen size: the paragraph or page at
 *  the top, how far it is scrolled past (unscaled pixels), sideways position (0..1), zoom, and
 *  how much of the document is on the professor's screen from there on (unscaled pixels). */
export interface DocView { anchor: number; offset: number; left: number; zoom: number; tall?: number }
export const DOC_START: DocView = { anchor: 0, offset: 0, left: 0, zoom: 1 };

export type DocMedia = Pick<MediaItem, 'id' | 'title' | 'mimeType' | 'originalName'>;
export type DocFormat = 'pdf' | 'docx' | 'text';

/** How the app can show this document itself; null = only download. */
export function docFormat(m: Pick<DocMedia, 'title' | 'mimeType' | 'originalName'>): DocFormat | null {
  const name = (m.originalName || m.title || '').toLowerCase();
  const mime = (m.mimeType || '').toLowerCase();
  if (mime === 'application/pdf' || name.endsWith('.pdf')) return 'pdf';
  if (mime.endsWith('wordprocessingml.document') || name.endsWith('.docx')) return 'docx';
  if (mime.startsWith('text/') || /\.(txt|csv)$/.test(name)) return 'text';
  return null;
}
export const canOpenTogether = (m: Pick<DocMedia, 'title' | 'mimeType' | 'originalName'>) => docFormat(m) !== null;

/** A value components can follow. */
function createStore<T>(initial: T) {
  let value = initial;
  const listeners = new Set<(v: T) => void>();
  return {
    get: () => value,
    set: (v: T) => { value = v; listeners.forEach((fn) => fn(v)); },
    use: () => {
      const [v, setV] = useState(value);
      useEffect(() => { setV(value); listeners.add(setV); return () => { listeners.delete(setV); }; }, []);
      return v;
    },
  };
}

// ---- Professor ----
export interface TeacherDoc { media: DocMedia; targets: 'ALL' | number[] }
const teacher = createStore<TeacherDoc | null>(null);
let view = DOC_START;
let sendTimer: number | null = null;

export const useTeacherDoc = teacher.use;

/** `full`: the last mark was refused, the document has too many. */
interface TeacherMarks extends DocMarks { ready: boolean; canUndo: boolean; canRedo: boolean; full?: boolean }
const NOT_READY: TeacherMarks = { ...NO_MARKS, ready: false, canUndo: false, canRedo: false };
const teacherMarks = createStore<TeacherMarks>(NOT_READY);
export const useTeacherMarks = teacherMarks.use;
const MAX_UNDO = 200;
let undoList: DocMarks[] = [];
let redoList: DocMarks[] = [];

const announce = () => {
  const d = teacher.get();
  if (!d) return;
  const now = teacherMarks.get();
  // After a network drop this screen has the latest marks; the first time the server has them.
  const mine = now.ready ? { marks: now.marks, scale: now.scale } : {};
  socket.emit('doc:open', { mediaId: d.media.id, targets: d.targets, view, ...mine }, (saved: DocMarks) => {
    if (teacher.get() === d && !teacherMarks.get().ready) teacherMarks.set({ ...NOT_READY, ...saved, ready: true });
  });
};

function showMarks(next: DocMarks) {
  const d = teacher.get(), now = teacherMarks.get();
  if (!d || !now.ready) return;
  const change = changeBetween(now, next);
  teacherMarks.set({ marks: next.marks, scale: next.scale, ready: true, canUndo: undoList.length > 0, canRedo: redoList.length > 0 });
  // Offline: everything is sent again on reconnecting.
  if (socket.connected && Object.keys(change).length) socket.emit('doc:marks', { mediaId: d.media.id, ...change });
}

/** Change the marks; can be undone. */
export function editMarks(edit: (now: DocMarks) => DocMarks) {
  const { ready, marks, scale } = teacherMarks.get();
  if (!ready) return;
  const now = { marks, scale }, next = edit(now);
  if (next.marks === marks && next.scale === scale) return;
  if (next.marks.length > marks.length && tooMany(next.marks)) { // rather no mark than one the students do not get
    teacherMarks.set({ ...teacherMarks.get(), full: true });
    sendLive({ pointer: null, draft: null });
    return;
  }
  undoList = [...undoList.slice(1 - MAX_UNDO), now];
  redoList = [];
  showMarks(next);
}
export function undoMarks() {
  const last = undoList.pop();
  if (!last) return;
  const { marks, scale } = teacherMarks.get();
  redoList.push({ marks, scale });
  showMarks(last);
}
export function redoMarks() {
  const next = redoList.pop();
  if (!next) return;
  const { marks, scale } = teacherMarks.get();
  undoList.push({ marks, scale });
  showMarks(next);
}

/** Pointer and unfinished strokes: shown to the students, not kept. `more`: `draft` has only the new points. */
export interface LiveMarks { pointer: LivePointer | null; draft: Mark | null; more?: boolean }
export function sendLive(live: LiveMarks) {
  const d = teacher.get();
  if (d && socket.connected) socket.emit('doc:live', { mediaId: d.media.id, ...live });
}

export function openTeacherDoc(media: DocMedia, targets: 'ALL' | number[]) {
  view = DOC_START;
  undoList = []; redoList = [];
  teacherMarks.set(NOT_READY);
  teacher.set({ media, targets });
  announce();
}

export function closeTeacherDoc() {
  if (!teacher.get()) return;
  if (sendTimer) { clearTimeout(sendTimer); sendTimer = null; }
  teacher.set(null);
  socket.emit('doc:close');
}

/** Send the professor's position, at most ~12 times a second; the last one always goes out. */
export function sendDocView(next: DocView) {
  view = next;
  if (sendTimer) return;
  sendTimer = window.setTimeout(() => {
    sendTimer = null;
    const d = teacher.get();
    // While offline the cabins are not told: opening it again after the return sends the place too.
    if (d && socket.connected) socket.emit('doc:view', { mediaId: d.media.id, view });
  }, 80);
}

/** Keeps the document open through a network drop. Used once, by the professor's viewer. */
export function followTeacherConnection(): () => void {
  // socket.ts registers the session on connect first
  const onConnect = () => { window.setTimeout(announce, 300); };
  const onClosed = () => { teacher.set(null); }; // the file was taken back or deleted
  socket.on('connect', onConnect);
  socket.on('doc:close', onClosed);
  return () => { socket.off('connect', onConnect); socket.off('doc:close', onClosed); };
}

// ---- Student ----
export interface StudentDoc { by: string; media: DocMedia; view: DocView; marks: DocMarks }
const student = createStore<StudentDoc | null>(null);
export const useStudentDoc = student.use;
const NOTHING_LIVE: LiveMarks = { pointer: null, draft: null };
const studentLive = createStore<LiveMarks>(NOTHING_LIVE);
export const useStudentLive = studentLive.use;

/** Without a connection nobody can turn the pages or close the document, and it covers the student's
 *  whole screen. So it goes away by itself, after the time the server also waits for a professor
 *  who dropped out. After the return the server says at once whether it is (still) open. */
const DOC_GRACE_MS = 20000;

type OpenEvent = { by: string; mediaId: string; title: string; mimeType: string; originalName: string | null; view: DocView; marks: Mark[]; scale: number };

export function followProfessorDocs(onOpened: () => void): () => void {
  const onOpen = (d: OpenEvent) => {
    const same = student.get()?.media.id === d.mediaId;
    student.set({ by: d.by, media: { id: d.mediaId, title: d.title, mimeType: d.mimeType, originalName: d.originalName }, view: d.view, marks: { marks: d.marks || [], scale: d.scale || 1 } });
    studentLive.set(NOTHING_LIVE);
    if (!same) onOpened();
  };
  const onView = (d: { by: string; mediaId: string; view: DocView }) => {
    const cur = student.get();
    if (cur && cur.by === d.by && cur.media.id === d.mediaId) student.set({ ...cur, view: d.view });
  };
  const isCurrent = (d: { by: string; mediaId: string }) => {
    const cur = student.get();
    return cur && cur.by === d.by && cur.media.id === d.mediaId ? cur : null;
  };
  const onMarks = (d: { by: string; mediaId: string } & MarksChange) => {
    const cur = isCurrent(d);
    if (!cur) return;
    student.set({ ...cur, marks: applyChange(cur.marks, d) });
    const live = studentLive.get(); // the finished stroke replaces the one being drawn
    if (d.add?.some((m) => m.id === live.draft?.id)) studentLive.set({ ...live, draft: null });
  };
  const onLive = (d: { by: string; mediaId: string } & LiveMarks) => {
    if (!isCurrent(d)) return;
    const before = studentLive.get().draft;
    let draft = d.draft;
    if (d.more && draft?.k === 'ink') draft = before?.k === 'ink' && before.id === draft.id ? { ...before, pts: [...before.pts, ...draft.pts] } : null;
    studentLive.set({ pointer: d.pointer, draft });
  };
  const onClose = (d: { by?: string }) => {
    const cur = student.get();
    if (cur && (!d?.by || d.by === cur.by)) student.set(null);
  };
  let graceTimer: number | undefined;
  const onDisconnect = () => { graceTimer = window.setTimeout(() => student.set(null), DOC_GRACE_MS); };
  const onConnect = () => window.clearTimeout(graceTimer);
  socket.on('doc:open', onOpen);
  socket.on('doc:view', onView);
  socket.on('doc:marks', onMarks);
  socket.on('doc:live', onLive);
  socket.on('doc:close', onClose);
  socket.on('disconnect', onDisconnect);
  socket.on('connect', onConnect);
  return () => {
    socket.off('doc:marks', onMarks); socket.off('doc:live', onLive);
    socket.off('doc:open', onOpen); socket.off('doc:view', onView); socket.off('doc:close', onClose);
    socket.off('disconnect', onDisconnect); socket.off('connect', onConnect);
    window.clearTimeout(graceTimer);
    student.set(null);
  };
}
