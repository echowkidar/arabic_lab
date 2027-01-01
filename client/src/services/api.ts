import { User, Cabin, Recording, MonitoringLog, Learner, StudentRecording, MediaItem, MediaShare, SharedMaterial } from '../types';
import { getLearnerSession, lockLearner } from './learnerSession';

export const SERVER_URL =
  import.meta.env.VITE_SERVER_URL ||
  (typeof window !== 'undefined'
    ? window.location.port === '5173'
      ? `${window.location.protocol}//${window.location.hostname}:5000`
      : ''
    : '');
const API_BASE = `${SERVER_URL}/api`;

// ---- Auth-failure bus: any helper that sees an expired/invalid/disabled session
// notifies subscribers (App logs the user out and shows a notice). ----
export type AuthFailureReason = 'ENDED' | 'DISABLED' | 'PASSWORD_CHANGED';
const authListeners = new Set<(reason: AuthFailureReason) => void>();
export function onAuthFailure(cb: (reason: AuthFailureReason) => void): () => void {
  authListeners.add(cb);
  return () => { authListeners.delete(cb); };
}
export function emitAuthFailure(reason: AuthFailureReason) {
  authListeners.forEach((l) => { try { l(reason); } catch { /* noop */ } });
}
/** Returns the failure reason if a 401/403 body means the account session is gone. */
function sessionFailureFrom(status: number, data: any, isLearnerCall = false): AuthFailureReason | null {
  if (status !== 401 && status !== 403) return null;
  const code = String(data?.error || '');
  if (code === 'ACCOUNT_DISABLED' || code === 'AUTH_DISABLED') return 'DISABLED';
  if (isLearnerCall) return null; // learner PIN/token problems never end the staff session
  if (/invalid or expired token|jwt expired|token (is )?(expired|invalid)|session expired/i.test(code + ' ' + String(data?.message || ''))) return 'ENDED';
  return null;
}
async function guardAuth(res: Response) {
  if (res.ok || (res.status !== 401 && res.status !== 403)) return;
  if (!localStorage.getItem('arabic_lab_token')) return;
  const data = await res.clone().json().catch(() => ({}));
  const reason = sessionFailureFrom(res.status, data);
  if (reason) emitAuthFailure(reason);
}
/** fetch() that reports expired/disabled sessions to the auth-failure bus. */
async function apiFetch(input: string, init?: RequestInit): Promise<Response> {
  const res = await fetch(input, init);
  await guardAuth(res);
  return res;
}

/** Decodes the `iat` (seconds) of a JWT without verifying it. */
export function tokenIssuedAt(token: string | null): number | null {
  try {
    if (!token) return null;
    const part = token.split('.')[1];
    const json = atob(part.replace(/-/g, '+').replace(/_/g, '/'));
    const iat = JSON.parse(json)?.iat;
    return typeof iat === 'number' ? iat : null;
  } catch { return null; }
}

/** Exchanges the current token for a fresh one (stored by the caller). */
export async function refreshAuthToken() {
  const res = await apiFetch(`${API_BASE}/auth/refresh`, { method: 'POST', headers: getAuthHeader() });
  if (!res.ok) throw new Error('Failed to refresh session');
  return res.json() as Promise<{ token: string; user: User }>;
}

function getAuthHeader(): HeadersInit {
  const token = localStorage.getItem('arabic_lab_token');
  return {
    'Content-Type': 'application/json',
    ...(token ? { Authorization: `Bearer ${token}` } : {}),
  };
}

export async function login(username: string, password: string, consent = false) {
  // Stays after signing out: tells the server that this browser has been used for this account,
  // so wrong passwords tried on other PCs cannot lock it out here.
  const deviceKey = `arabic_lab_device:${username.toLowerCase().trim()}`;
  const res = await fetch(`${API_BASE}/auth/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ username, password, consent, deviceToken: localStorage.getItem(deviceKey) }),
  });
  if (!res.ok) {
    const error = await res.json().catch(() => ({ error: 'Login failed' }));
    throw new Error(error.error || 'Login failed');
  }
  const data = await res.json() as { token: string; deviceToken?: string; user: User };
  if (data.deviceToken) localStorage.setItem(deviceKey, data.deviceToken);
  return data;
}

export async function getMe() {
  const res = await fetch(`${API_BASE}/auth/me`, {
    headers: getAuthHeader(),
  });
  if (!res.ok) {
    const data = await res.json().catch(() => ({}));
    const err: any = new Error('Failed to fetch profile');
    err.status = res.status;
    err.code = data?.error;
    throw err;
  }
  return res.json() as Promise<{ user: User; hasConsented: boolean }>;
}

export async function giveConsent() {
  const res = await apiFetch(`${API_BASE}/auth/consent`, {
    method: 'POST',
    headers: getAuthHeader(),
  });
  if (!res.ok) throw new Error('Failed to submit consent');
  return res.json();
}

export async function fetchCabins(): Promise<Cabin[]> {
  const res = await apiFetch(`${API_BASE}/cabins`, {
    headers: getAuthHeader(),
  });
  if (!res.ok) throw new Error('Failed to fetch cabins');
  const data = await res.json();
  return data.cabins;
}

export async function fetchUsers(): Promise<User[]> {
  const res = await apiFetch(`${API_BASE}/users`, {
    headers: getAuthHeader(),
  });
  if (!res.ok) throw new Error('Failed to fetch users');
  const data = await res.json();
  return data.users;
}

export async function resetPassword(userId: string, newPassword: string) {
  const res = await apiFetch(`${API_BASE}/users/reset-password`, {
    method: 'POST',
    headers: getAuthHeader(),
    body: JSON.stringify({ userId, newPassword }),
  });
  if (!res.ok) throw new Error((await res.json().catch(() => ({}))).error || 'Failed to reset password');
  return res.json();
}

/** One new password for all cabin accounts of the lab. Their PCs are signed out. */
export const setCabinPassword = (newPassword: string) =>
  request<{ success: boolean; changed: number }>('/users/cabin-password', { method: 'POST', json: { newPassword } });

/** The server then signs this account out on every device, this one included. */
export const changeOwnPassword = (currentPassword: string, newPassword: string) =>
  request<{ success: boolean }>('/auth/change-password', { method: 'POST', json: { currentPassword, newPassword } });

export async function toggleUserActive(userId: string) {
  const res = await apiFetch(`${API_BASE}/users/${userId}/toggle-active`, {
    method: 'PATCH',
    headers: getAuthHeader(),
  });
  if (!res.ok) throw new Error((await res.json().catch(() => ({}))).error || 'Failed to toggle active status');
  return res.json();
}

export async function fetchRecordings(): Promise<Recording[]> {
  const res = await apiFetch(`${API_BASE}/recordings`, {
    headers: getAuthHeader(),
  });
  if (!res.ok) throw new Error('Failed to fetch recordings');
  const data = await res.json();
  return data.recordings;
}

export async function uploadRecording(formData: FormData) {
  const token = localStorage.getItem('arabic_lab_token');
  const res = await apiFetch(`${API_BASE}/recordings/upload`, {
    method: 'POST',
    headers: {
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
    },
    body: formData,
  });
  if (!res.ok) throw new Error('Failed to upload recording');
  return res.json();
}

/** Rename a lab recording and/or store its measured length (only fills a missing length). */
export async function updateRecording(id: string, patch: { title?: string; durationSec?: number }) {
  const res = await apiFetch(`${API_BASE}/recordings/${id}`, {
    method: 'PATCH',
    headers: { ...getAuthHeader(), 'Content-Type': 'application/json' },
    body: JSON.stringify(patch),
  });
  if (!res.ok) throw new Error((await res.json().catch(() => ({}))).error || 'Failed to update recording');
  return res.json();
}

export async function deleteRecording(id: string) {
  const res = await apiFetch(`${API_BASE}/recordings/${id}`, {
    method: 'DELETE',
    headers: getAuthHeader(),
  });
  if (!res.ok) throw new Error('Failed to delete recording');
  return res.json();
}

export async function fetchAuditLogs(): Promise<MonitoringLog[]> {
  const res = await apiFetch(`${API_BASE}/audit`, {
    headers: getAuthHeader(),
  });
  if (!res.ok) throw new Error('Failed to fetch audit logs');
  const data = await res.json();
  return data.logs;
}

export async function logAudit(cabinNumber: number, action: 'SCREEN_VIEW' | 'AUDIO_LISTEN' | 'WEBCAM_VIEW') {
  const res = await apiFetch(`${API_BASE}/audit/log`, {
    method: 'POST',
    headers: getAuthHeader(),
    body: JSON.stringify({ cabinNumber, action }),
  });
  if (!res.ok) console.warn('Failed to record audit log');
  return res.json();
}


// ---- Shared request helper for the newer endpoints ----
// Throws an Error whose message is the server's user-friendly `error` text,
// with `.code` (e.g. PIN_REQUIRED / PIN_EXPIRED) and `.status` attached.
export async function request<T>(path: string, init: RequestInit & { learner?: boolean; json?: unknown } = {}): Promise<T> {
  const token = localStorage.getItem('arabic_lab_token');
  const headers: Record<string, string> = { ...(token ? { Authorization: `Bearer ${token}` } : {}) };
  if (init.learner) {
    const s = getLearnerSession();
    if (s) headers['X-Learner-Token'] = s.token;
  }
  let body = init.body;
  if (init.json !== undefined) {
    headers['Content-Type'] = 'application/json';
    body = JSON.stringify(init.json);
  }
  const res = await fetch(`${API_BASE}${path}`, { ...init, headers: { ...headers, ...(init.headers as any) }, body });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    const err: any = new Error(data.message || data.error || `Request failed (${res.status})`);
    err.status = res.status;
    err.code = data.error;
    const failure = localStorage.getItem('arabic_lab_token') ? sessionFailureFrom(res.status, data, Boolean(init.learner)) : null;
    if (failure) emitAuthFailure(failure);
    if (res.status === 401 && init.learner && (data.error === 'PIN_EXPIRED' || data.error === 'PIN_REQUIRED')) lockLearner();
    throw err;
  }
  return data as T;
}

// ---- Learner (Roll No + PIN) ----
export const registerLearner = (rollNo: string, name: string, pin: string) =>
  request<{ learner: Learner; learnerToken: string }>('/learners/register', { method: 'POST', json: { rollNo, name, pin } });
export const unlockLearner = (rollNo: string, pin: string) =>
  request<{ learner: Learner; learnerToken: string }>('/learners/unlock', { method: 'POST', json: { rollNo, pin } });
export const listLearners = () =>
  request<{ learners: (Learner & { createdAt: string; lockedUntil?: string | null; _count: { recordings: number } })[] }>('/learners').then((d) => d.learners);
export const resetLearnerPin = (id: string, pin: string) =>
  request<{ success: boolean }>(`/learners/${id}/reset-pin`, { method: 'POST', json: { pin } });

// ---- Student voice recordings ----
export function uploadStudentRecording(blob: Blob, title: string, durationSec: number) {
  const fd = new FormData();
  const ext = blob.type.includes('ogg') ? 'ogg' : blob.type.includes('mpeg') ? 'mp3' : 'webm';
  fd.append('audio', blob, `voice-${Date.now()}.${ext}`);
  fd.append('title', title);
  fd.append('durationSec', String(durationSec));
  return request<{ recording: StudentRecording }>('/student-recordings', { method: 'POST', body: fd, learner: true }).then((d) => d.recording);
}
export const listMyRecordings = () =>
  request<{ recordings: StudentRecording[] }>('/student-recordings/mine', { learner: true }).then((d) => d.recordings);
export const submitRecording = (id: string) =>
  request<{ recording: StudentRecording }>(`/student-recordings/${id}/submit`, { method: 'POST', learner: true }).then((d) => d.recording);
export const deleteMyRecording = (id: string) =>
  request<{ success: boolean }>(`/student-recordings/mine/${id}`, { method: 'DELETE', learner: true });

export const listSubmissions = (status: 'PENDING' | 'GRADED' | 'ALL') =>
  request<{ recordings: StudentRecording[] }>(`/student-recordings?status=${status}`).then((d) => d.recordings);
/** How much student work waits for the professor: as many as the two lists show under "Pending". */
export interface PendingWork { recordings: number; practice: number }
export const countPendingWork = () => request<PendingWork>('/submissions/pending');
export const gradeRecording = (id: string, marks: number, maxMarks: number, remark: string) =>
  request<{ recording: StudentRecording }>(`/student-recordings/${id}/grade`, { method: 'PATCH', json: { marks, maxMarks, remark } }).then((d) => d.recording);
export const setRecordingLock = (id: string, locked: boolean) =>
  request<{ recording: StudentRecording }>(`/student-recordings/${id}/lock`, { method: 'PATCH', json: { locked } }).then((d) => d.recording);
export const deleteSubmission = (id: string) =>
  request<{ success: boolean }>(`/student-recordings/${id}`, { method: 'DELETE' });
/** One track of a practice session, whoever recorded it (staff). */
export const deletePracticeTrack = (trackId: string) => request<{ success: boolean }>(`/practice/tracks/${trackId}`, { method: 'DELETE' });

// ---- Media library & sharing ----
export function uploadMediaItem(file: Blob, opts: { title?: string; durationSec?: number; source?: 'UPLOAD' | 'PROF_RECORDING'; filename?: string } = {}) {
  const fd = new FormData();
  fd.append('media', file, opts.filename || (file as File).name || `recording-${Date.now()}.webm`);
  if (opts.title) fd.append('title', opts.title);
  if (opts.durationSec) fd.append('durationSec', String(opts.durationSec));
  if (opts.source) fd.append('source', opts.source);
  return request<{ media: MediaItem }>('/media', { method: 'POST', body: fd }).then((d) => d.media);
}
export const listMediaItems = () => request<{ media: MediaItem[] }>('/media').then((d) => d.media);
export const renameMediaItem = (id: string, title: string) =>
  request<{ media: MediaItem }>(`/media/${id}`, { method: 'PATCH', json: { title } }).then((d) => d.media);
export const deleteMediaItem = (id: string) => request<{ success: boolean }>(`/media/${id}`, { method: 'DELETE' });

export const shareMediaItems = (mediaIds: string[], targetType: 'ALL' | 'CABINS', cabins: number[], mode: 'student' | 'synced') =>
  request<{ shares: unknown[] }>('/media-shares', { method: 'POST', json: { mediaIds, targetType, cabins, mode } });
export const listMediaShares = () => request<{ shares: MediaShare[] }>('/media-shares').then((d) => (d.shares || []).filter((x) => x && x.media));
export const revokeMediaShare = (id: string) => request<{ success: boolean }>(`/media-shares/${id}`, { method: 'DELETE' });
export const listMySharedMedia = () => request<{ items: SharedMaterial[] }>('/media-shares/mine').then((d) => (d.items || []).filter((x) => x && x.media));

// ---- Signed playback URLs (audio/video elements can't send auth headers) ----
export async function getPlaybackUrl(type: 'student' | 'media' | 'recording', id: string): Promise<string> {
  const d = await request<{ url: string }>(`/files/sign?type=${type}&id=${encodeURIComponent(id)}`, { learner: type === 'student' });
  return `${SERVER_URL}${d.url}`;
}

/** Signed URL that forces a download (original filename) for media items. */
export function withDownload(url: string): string {
  return url + (url.includes('?') ? '&' : '?') + 'download=1';
}

/** Triggers a browser download of a media item via its signed URL. */
export async function downloadMediaItem(id: string): Promise<void> {
  const url = withDownload(await getPlaybackUrl('media', id));
  const a = document.createElement('a');
  a.href = url;
  a.download = '';
  a.rel = 'noopener';
  document.body.appendChild(a);
  a.click();
  a.remove();
}

export type CabinPermission = { cabinNumber: number; allowPeerCalls: boolean; allowLogout: boolean };
export const updateCabinPermissions = (
  cabins: number[] | 'ALL',
  patch: { allowPeerCalls?: boolean; allowLogout?: boolean },
) =>
  request<{ cabins: CabinPermission[] }>('/cabins/permissions', { method: 'PATCH', json: { cabins, ...patch } }).then((d) => d.cabins);
