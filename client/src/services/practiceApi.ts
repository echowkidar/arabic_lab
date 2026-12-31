import { request, SERVER_URL } from './api';

// ---- Practice studio (multitrack sessions) ----
export interface PracticeTrack {
  id: string;
  sessionId: string;
  name: string;
  mimeType: string;
  durationSec: number;
  offsetSec: number;
  volume: number;
  muted: boolean;
  sizeBytes: number;
  order: number;
  createdAt: string;
  fromProfessor?: boolean; // recorded by the professor in a call: the voice to practise with
  locked: boolean; // reviewed by the professor: the student can no longer change or delete it
}

export type PracticeStatus = 'DRAFT' | 'SUBMITTED' | 'REVIEWED';

export interface PracticeSession {
  id: string;
  learnerId: string;
  cabinNumber: number | null;
  title: string;
  referenceMediaId: string | null;
  referenceTitle: string | null;
  referenceKind: 'AUDIO' | 'VIDEO' | null;
  status: PracticeStatus;
  submittedAt: string | null;
  remark: string | null;
  marks: number | null;
  maxMarks: number;
  reviewedAt: string | null;
  createdAt: string;
  updatedAt: string;
  tracks: PracticeTrack[];
  learner?: { id: string; rollNo: string; name: string };
}

export const MAX_PRACTICE_TRACKS = 12;

/** Recorded after the review: the professor still has to listen to it. */
export const isNewTake = (session: PracticeSession, track: PracticeTrack) => session.status === 'REVIEWED' && !track.locked;

// Student (learner PIN session)
export const createMyPracticeSession = (title: string, referenceMediaId?: string | null) =>
  request<{ session: PracticeSession }>('/practice/sessions/mine', { method: 'POST', learner: true, json: { title, referenceMediaId: referenceMediaId || undefined } }).then((d) => d.session);
export const createPracticeFromRecording = (recordingId: string) =>
  request<{ session: PracticeSession }>(`/practice/sessions/mine/from-recording/${recordingId}`, { method: 'POST', learner: true }).then((d) => d.session);
export const listMyPracticeSessions = () =>
  request<{ sessions: PracticeSession[] }>('/practice/sessions/mine', { learner: true }).then((d) => d.sessions);
export const getMyPracticeSession = (id: string) =>
  request<{ session: PracticeSession }>(`/practice/sessions/mine/${id}`, { learner: true }).then((d) => d.session);
export const updateMyPracticeSession = (id: string, patch: { title?: string; referenceMediaId?: string | null }) =>
  request<{ session: PracticeSession }>(`/practice/sessions/mine/${id}`, { method: 'PATCH', learner: true, json: patch }).then((d) => d.session);
export const deleteMyPracticeSession = (id: string) =>
  request<{ success: boolean }>(`/practice/sessions/mine/${id}`, { method: 'DELETE', learner: true });
export function uploadPracticeTrack(sessionId: string, blob: Blob, meta: { name: string; offsetSec: number; durationSec: number; fromProfessor?: boolean }) {
  const fd = new FormData();
  const ext = blob.type.includes('ogg') ? 'ogg' : blob.type.includes('mpeg') ? 'mp3' : 'webm';
  fd.append('audio', blob, `take.${ext}`);
  fd.append('name', meta.name);
  fd.append('offsetSec', String(meta.offsetSec));
  fd.append('durationSec', String(meta.durationSec));
  if (meta.fromProfessor) fd.append('fromProfessor', 'true');
  return request<{ track: PracticeTrack }>(`/practice/sessions/mine/${sessionId}/tracks`, { method: 'POST', learner: true, body: fd }).then((d) => d.track);
}
export const updateMyPracticeTrack = (trackId: string, patch: { name?: string; volume?: number; muted?: boolean; offsetSec?: number }) =>
  request<{ track: PracticeTrack }>(`/practice/tracks/mine/${trackId}`, { method: 'PATCH', learner: true, json: patch }).then((d) => d.track);
export const deleteMyPracticeTrack = (trackId: string) =>
  request<{ success: boolean }>(`/practice/tracks/mine/${trackId}`, { method: 'DELETE', learner: true });
export const submitMyPracticeSession = (id: string) =>
  request<{ session: PracticeSession }>(`/practice/sessions/mine/${id}/submit`, { method: 'POST', learner: true }).then((d) => d.session);

// Staff
export const listPracticeSessions = (status: 'PENDING' | 'REVIEWED' | 'ALL') =>
  request<{ sessions: PracticeSession[] }>(`/practice/sessions?status=${status}`).then((d) => d.sessions);
export const getPracticeSession = (id: string) =>
  request<{ session: PracticeSession }>(`/practice/sessions/${id}`).then((d) => d.session);
export const reviewPracticeSession = (id: string, body: { remark?: string; marks?: number | null; maxMarks?: number }) =>
  request<{ session: PracticeSession }>(`/practice/sessions/${id}/review`, { method: 'PATCH', json: body }).then((d) => d.session);
export const deletePracticeSession = (id: string) =>
  request<{ success: boolean }>(`/practice/sessions/${id}`, { method: 'DELETE' });

// Signed URL for one track (learner header on the student side, staff token otherwise)
export async function getTrackUrl(trackId: string, learner: boolean): Promise<string> {
  const d = await request<{ url: string }>(`/files/sign?type=track&id=${encodeURIComponent(trackId)}`, { learner });
  return `${SERVER_URL}${d.url}`;
}
