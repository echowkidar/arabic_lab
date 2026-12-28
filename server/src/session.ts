import crypto from 'crypto';
import jwt from 'jsonwebtoken';
import { prisma } from './prisma.js';
import { JWT_SECRET } from './config.js';

export interface SessionUser {
  id: string;
  username: string;
  name: string;
  role: string;
  cabinNumber: number | null;
}

// Changes with every new password, so all older logins of that account stop working.
function passwordStamp(passwordHash: string): string {
  return crypto.createHmac('sha256', JWT_SECRET).update(passwordHash).digest('base64url').slice(0, 16);
}

export function signUserToken(user: { id: string; passwordHash: string }): string {
  return jwt.sign({ id: user.id, pv: passwordStamp(user.passwordHash) }, JWT_SECRET, { expiresIn: '24h' });
}

/** Whose login this is right now. Role and cabin always come from the database, never from the token. */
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
  return { user: { id: row.id, username: row.username, name: row.name, role: row.role, cabinNumber: row.cabinNumber } };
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
