import crypto from 'crypto';
import jwt from 'jsonwebtoken';
import type { Request } from 'express';
import type { Lab, User } from '@prisma/client';
import { prisma } from './prisma.js';
import { JWT_SECRET } from './config.js';
import { cabinLimitOf, cabinSlots } from './labs.js';

export interface SessionUser {
  id: string;
  username: string;
  name: string;
  role: string;
  cabinNumber: number | null;
  /** The lab all of this account's work belongs to; null for the app owner. */
  labId: string | null;
  /** Active cabins of that lab. */
  cabinLimit: number;
  /** false: a cabin that no licence key covers (yet). It may stay signed in, and nothing else. */
  licensed: boolean;
}

export const coversCabin = (limit: number, cabinNumber: number | null) => cabinNumber !== null && cabinNumber >= 1 && cabinNumber <= limit;

async function sessionUser(row: User): Promise<SessionUser> {
  const cabinLimit = await cabinLimitOf(row.labId);
  return {
    id: row.id, username: row.username, name: row.name, role: row.role, cabinNumber: row.cabinNumber,
    labId: row.labId, cabinLimit, licensed: row.role !== 'STUDENT' || coversCabin(cabinLimit, row.cabinNumber),
  };
}

/** The account as its own page gets it (sign-in, refresh, start of the page). */
export async function accountView(row: User & { lab: Lab | null }) {
  const { cabinLimit, licensed } = await sessionUser(row);
  return {
    id: row.id,
    name: row.name,
    username: row.username,
    role: row.role,
    cabinNumber: row.cabinNumber,
    isActive: row.isActive,
    createdAt: row.createdAt,
    consentGivenAt: row.consentGivenAt,
    hasConsented: Boolean(row.consentGivenAt),
    allowPeerCalls: row.allowPeerCalls,
    allowLogout: row.allowLogout,
    licensed,
    lab: row.lab && {
      id: row.lab.id, name: row.lab.name, code: row.lab.code, department: row.lab.department,
      cabinLimit, cabinSlots: cabinSlots(cabinLimit),
    },
  };
}

// Changes with every new password, so all older logins of that account stop working.
function passwordStamp(passwordHash: string): string {
  return crypto.createHmac('sha256', JWT_SECRET).update(passwordHash).digest('base64url').slice(0, 16);
}

export function signUserToken(user: { id: string; passwordHash: string }): string {
  return jwt.sign({ id: user.id, pv: passwordStamp(user.passwordHash) }, JWT_SECRET, { expiresIn: '24h' });
}

/** Whose login this is right now. Role, lab and cabin always come from the database, never from the token. */
export async function verifyUserToken(token: string): Promise<{ user: SessionUser } | { error: 'INVALID' | 'DISABLED' }> {
  let decoded: any;
  try {
    decoded = jwt.verify(token, JWT_SECRET);
  } catch {
    return { error: 'INVALID' };
  }
  const row = await prisma.user.findUnique({ where: { id: String(decoded?.id || '') } });
  if (!row || !row.isActive) return { error: 'DISABLED' };
  if (decoded.pv !== passwordStamp(row.passwordHash)) return { error: 'INVALID' };
  return { user: await sessionUser(row) };
}

/**
 * Remembers that this browser has signed in to this account before. It opens nothing by itself:
 * it only keeps wrong passwords tried on other PCs from locking this one out.
 */
export function signDeviceToken(userId: string): string {
  return jwt.sign({ kind: 'device', userId, device: crypto.randomUUID() }, JWT_SECRET, { expiresIn: '365d' });
}

/** The id of a browser that has signed in to this account before, otherwise null. */
export function knownDevice(token: unknown, userId: string): string | null {
  try {
    const d = jwt.verify(String(token || ''), JWT_SECRET) as any;
    return d?.kind === 'device' && d.userId === userId ? String(d.device) : null;
  } catch {
    return null;
  }
}

export const recordSignIn = (userId: string, req: Request) => prisma.session.create({
  data: {
    userId,
    deviceInfo: req.headers['user-agent'] || 'Web Client',
    ipAddress: req.ip || req.socket.remoteAddress,
  },
});
