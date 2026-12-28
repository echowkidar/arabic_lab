// Documents opened together: the professor scrolls and zooms, the students' screens follow.
import { useEffect, useState } from 'react';
import type { MediaItem } from '../types';
import { socket } from './socket';

/** Place in a document that means the same on every screen size: the paragraph or page at
 *  the top, how far it is scrolled past (unscaled pixels), sideways position (0..1), zoom. */
export interface DocView { anchor: number; offset: number; left: number; zoom: number }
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

const announce = () => {
  const d = teacher.get();
  if (d) socket.emit('doc:open', { mediaId: d.media.id, targets: d.targets, view });
};

export function openTeacherDoc(media: DocMedia, targets: 'ALL' | number[]) {
  view = DOC_START;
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
    if (d) socket.emit('doc:view', { mediaId: d.media.id, view });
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
export interface StudentDoc { by: string; media: DocMedia; view: DocView }
const student = createStore<StudentDoc | null>(null);
export const useStudentDoc = student.use;

type OpenEvent = { by: string; mediaId: string; title: string; mimeType: string; originalName: string | null; view: DocView };

export function followProfessorDocs(onOpened: () => void): () => void {
  const onOpen = (d: OpenEvent) => {
    const same = student.get()?.media.id === d.mediaId;
    student.set({ by: d.by, media: { id: d.mediaId, title: d.title, mimeType: d.mimeType, originalName: d.originalName }, view: d.view });
    if (!same) onOpened();
  };
  const onView = (d: { by: string; mediaId: string; view: DocView }) => {
    const cur = student.get();
    if (cur && cur.by === d.by && cur.media.id === d.mediaId) student.set({ ...cur, view: d.view });
  };
  const onClose = (d: { by?: string }) => {
    const cur = student.get();
    if (cur && (!d?.by || d.by === cur.by)) student.set(null);
  };
  socket.on('doc:open', onOpen);
  socket.on('doc:view', onView);
  socket.on('doc:close', onClose);
  return () => {
    socket.off('doc:open', onOpen); socket.off('doc:view', onView); socket.off('doc:close', onClose);
    student.set(null);
  };
}
