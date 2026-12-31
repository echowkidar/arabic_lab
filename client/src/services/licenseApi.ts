import type { User } from '../types';
import { request } from './api';

// ---- Shapes the server sends (server/src/controllers/license.controller.ts, owner.controller.ts) ----
export type LicenseStatus = 'UNUSED' | 'ACTIVE' | 'BLOCKED';

/** What a professor sees of one key of the lab. */
export interface LabLicenseKey {
  number: string;            // "LIC-00012"
  keyMasked: string;         // "ALAB-•••••-•••••-•••••-7QXK2"
  cabins: number;
  status: LicenseStatus;     // ACTIVE or BLOCKED here
  issuedAt: string;
  activatedAt: string | null;
  activatedBy: string | null;
  blockReason: string | null;
}

export interface LabLicense {
  lab: { id: string; name: string; code: string; department: string | null };
  status: 'ACTIVE' | 'INACTIVE'; // INACTIVE: no cabin is covered
  validity: 'LIFETIME';
  cabinLimit: number;
  cabinSlots: number;
  /** Sign-in names of the active cabins, in order: ["cabin01", ...] */
  cabinUsernames: string[];
  licenses: LabLicenseKey[]; // newest first
}

/** What a key would do, before it is used. */
export interface KeyPreview {
  cabins: number;      // cabins of this key
  currentLimit: number;
  newLimit: number;    // after using it
  newAccounts: number; // cabin accounts that will be created: they need a password when > 0
}

export interface OwnerProfessor {
  id: string; name: string; username: string; role: 'PROFESSOR' | 'ADMIN'; isActive: boolean; lastLoginAt: string | null;
}
export interface OwnerLab {
  id: string; name: string; code: string; department: string | null; contact: string | null; createdAt: string;
  cabinLimit: number; onlineCabins: number;
  professors: OwnerProfessor[];
  canDelete: boolean; // nothing was ever done in it
}
export interface LicenseEvent { at: string; action: 'ISSUED' | 'ACTIVATED' | 'BLOCKED' | 'UNBLOCKED' | 'HIDDEN' | 'SHOWN'; actor: string; detail: string | null }
export interface OwnerLicense {
  id: number; number: string; key: string; cabins: number; status: LicenseStatus;
  note: string | null;
  /** The lab that uses the key, or the only lab that may use it. null: any lab. */
  lab: { id: string; name: string; code: string } | null;
  issuedAt: string; issuedBy: string;
  activatedAt: string | null; activatedBy: string | null;
  blockedAt: string | null; blockReason: string | null;
  hidden: boolean; // blocked, and the lab does not see it in its list
  events: LicenseEvent[]; // oldest first
}
export interface OwnerOverview { labs: OwnerLab[]; licenses: OwnerLicense[]; maxCabinsPerKey: number; maxCabinsPerLab: number }

/** The server's short code for "why not", for a translated message. */
export type LicenseError =
  | 'KEY_INVALID' | 'KEY_UNKNOWN' | 'KEY_USED' | 'KEY_BLOCKED' | 'KEY_OTHER_LAB' | 'TOO_MANY_CABINS' | 'PASSWORD_NEEDED'
  | 'NAME_NEEDED' | 'CODE_INVALID' | 'CODE_TAKEN' | 'USERNAME_INVALID' | 'USERNAME_TAKEN' | 'PASSWORD_SHORT' | 'LAB_IN_USE' | 'TOO_MANY_TRIES';
/** Errors thrown below carry the code in `.code`; `.message` is English. */
export const licenseErrorCode = (e: unknown) => (e as { code?: string } | null)?.code as LicenseError | undefined;

// ---- Professor / lab admin ----
export const fetchLabLicense = () => request<LabLicense>('/license');
export const checkKey = (key: string) => request<KeyPreview>('/license/check', { method: 'POST', json: { key } });
export const activateKey = (key: string, cabinPassword?: string) =>
  request<{ license: LabLicense; createdAccounts: string[] }>('/license/activate', { method: 'POST', json: { key, cabinPassword } });

// ---- A new lab starts by itself with its first key (sign-in page, no account yet) ----
export interface NewLabForm {
  key: string; labName: string; code: string; department?: string;
  professorName: string; username: string; password: string; cabinPassword: string;
}
export const registerLab = (form: NewLabForm) =>
  request<{ token: string; deviceToken: string; user: User; createdAccounts: string[] }>('/license/register', { method: 'POST', json: form });

// ---- App owner ----
export const fetchOwnerOverview = () => request<OwnerOverview>('/owner/overview');
export const createLab = (lab: { name: string; code: string; department?: string; contact?: string; professorName: string; username: string; password: string }) =>
  request<{ lab: OwnerLab }>('/owner/labs', { method: 'POST', json: lab });
export const updateLab = (id: string, change: { name?: string; department?: string; contact?: string }) =>
  request<{ lab: OwnerLab }>(`/owner/labs/${id}`, { method: 'PATCH', json: change });
export const deleteLab = (id: string) => request<{ success: boolean }>(`/owner/labs/${id}`, { method: 'DELETE' });
export const addProfessor = (labId: string, professor: { name: string; username: string; password: string }) =>
  request<{ lab: OwnerLab }>(`/owner/labs/${labId}/professors`, { method: 'POST', json: professor });
export const resetProfessorPassword = (userId: string, newPassword: string) =>
  request<{ success: boolean }>(`/owner/users/${userId}/password`, { method: 'POST', json: { newPassword } });
export const setProfessorActive = (userId: string, isActive: boolean) =>
  request<{ success: boolean }>(`/owner/users/${userId}/active`, { method: 'PATCH', json: { isActive } });
export const issueKey = (key: { cabins: number; labId?: string; note?: string }) =>
  request<{ license: OwnerLicense }>('/owner/licenses', { method: 'POST', json: key });
export const setKeyBlocked = (id: number, blocked: boolean, reason?: string) =>
  request<{ license: OwnerLicense }>(`/owner/licenses/${id}`, { method: 'PATCH', json: { blocked, reason } });
/** Only for a blocked key. */
export const setKeyHidden = (id: number, hidden: boolean) =>
  request<{ license: OwnerLicense }>(`/owner/licenses/${id}/hidden`, { method: 'PATCH', json: { hidden } });
