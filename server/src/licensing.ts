import type { Response } from 'express';
import type { License, Prisma } from '@prisma/client';
import bcrypt from 'bcryptjs';
import { prisma } from './prisma.js';
import { AuthRequest } from './middleware/auth.js';
import { MAX_CABINS_PER_LAB, cabinLimitOf, cabinName, cabinUsername } from './labs.js';
import { readLicenseKey } from './licenseKey.js';

// The rules for labs and licence keys, used by the professor's and the app owner's side.

const REFUSALS = {
  KEY_INVALID: [400, 'This is not a complete licence key. Please check it letter by letter.'],
  KEY_UNKNOWN: [404, 'This licence key does not exist.'],
  KEY_USED: [409, 'This licence key has already been used.'],
  KEY_BLOCKED: [409, 'This licence key has been stopped. Please ask the app owner.'],
  KEY_OTHER_LAB: [409, 'This licence key was issued for another lab.'],
  TOO_MANY_CABINS: [409, `A lab can have at most ${MAX_CABINS_PER_LAB} cabins.`],
  PASSWORD_NEEDED: [400, 'Choose a password for the new cabin accounts.'],
  NAME_NEEDED: [400, 'Please fill in the names.'],
  CODE_INVALID: [400, 'The short code needs 2 to 12 letters (a-z) or digits.'],
  CODE_TAKEN: [409, 'Another lab uses this short code already.'],
  USERNAME_INVALID: [400, 'The username needs 3 to 40 letters (a-z), digits, dots or dashes, and must not look like a cabin name.'],
  USERNAME_TAKEN: [409, 'This username is already taken.'],
  PASSWORD_SHORT: [400, 'The password needs at least 6 characters.'],
  LAB_IN_USE: [409, 'This lab has been used already and cannot be deleted.'],
  TOO_MANY_TRIES: [429, 'Too many wrong keys. Please try again in a few minutes.'],
} as const satisfies Record<string, readonly [number, string]>;

/** Said to the user as `error` (the page translates it) and `message` (English). */
export class Refusal extends Error {
  constructor(readonly code: keyof typeof REFUSALS) { super(REFUSALS[code][1]); }
}

export const answering = (handler: (req: AuthRequest, res: Response) => Promise<unknown>) => async (req: AuthRequest, res: Response) => {
  try {
    await handler(req, res);
  } catch (e: any) {
    // Two people took the same name at the same moment.
    const taken = e?.code === 'P2002' && (String(e.meta?.target).includes('username') ? 'USERNAME_TAKEN' : String(e.meta?.target).includes('code') ? 'CODE_TAKEN' : null);
    const refusal = e instanceof Refusal ? e : taken ? new Refusal(taken) : null;
    if (refusal) return res.status(REFUSALS[refusal.code][0]).json({ error: refusal.code, message: refusal.message });
    console.error('Licence error:', e);
    return res.status(500).json({ error: 'Internal server error' });
  }
};

// ---- What people type ----
export const text = (v: unknown, max: number) => (typeof v === 'string' ? v.trim().replace(/\s+/g, ' ').slice(0, max) : '');
export function nameFrom(v: unknown): string {
  const name = text(v, 80);
  if (!name) throw new Refusal('NAME_NEEDED');
  return name;
}
export function passwordFrom(v: unknown): string {
  if (typeof v !== 'string' || v.length < 6) throw new Refusal('PASSWORD_SHORT');
  return v;
}

/** Checked and ready to be stored; the password is hashed before the database is locked. */
export async function newProfessor(v: { name?: unknown; username?: unknown; password?: unknown }) {
  const name = nameFrom(v.name);
  const username = text(v.username, 60).toLowerCase();
  if (!/^[a-z0-9][a-z0-9._-]{2,39}$/.test(username) || /cabin\d+$/.test(username)) throw new Refusal('USERNAME_INVALID');
  const password = passwordFrom(v.password);
  if (await prisma.user.findUnique({ where: { username }, select: { id: true } })) throw new Refusal('USERNAME_TAKEN');
  return { name, username, passwordHash: await bcrypt.hash(password, 10), role: 'PROFESSOR' };
}

export async function newLab(v: { name?: unknown; code?: unknown; department?: unknown; contact?: unknown }) {
  const name = nameFrom(v.name);
  const code = text(v.code, 40).toLowerCase();
  if (!/^[a-z0-9]{2,12}$/.test(code)) throw new Refusal('CODE_INVALID');
  if (await prisma.lab.findUnique({ where: { code }, select: { id: true } })) throw new Refusal('CODE_TAKEN');
  return { name, code, department: text(v.department, 80) || null, contact: text(v.contact, 120) || null };
}

// ---- Keys ----
/** The unused key, if this lab may use it. `labId` null: a lab that does not exist yet. */
export async function findUsableKey(input: unknown, labId: string | null): Promise<License> {
  const key = readLicenseKey(input);
  if (!key) throw new Refusal('KEY_INVALID');
  const license = await prisma.license.findUnique({ where: { key } });
  if (!license) throw new Refusal('KEY_UNKNOWN');
  if (license.activatedAt) throw new Refusal('KEY_USED');
  if (license.blockedAt) throw new Refusal('KEY_BLOCKED');
  if (license.labId && license.labId !== labId) throw new Refusal('KEY_OTHER_LAB');
  return license;
}

type Tx = Prisma.TransactionClient;

/** Cabins 1 to `limit` that have no account in this lab yet. */
export async function missingCabins(labId: string, limit: number, db: Tx = prisma): Promise<number[]> {
  const rows = await db.user.findMany({ where: { labId, cabinNumber: { not: null } }, select: { cabinNumber: true } });
  const have = new Set(rows.map((r) => r.cabinNumber));
  return Array.from({ length: limit }, (_, i) => i + 1).filter((n) => !have.has(n));
}

/** Uses the key for this lab and creates the cabin accounts it lacks. Returns their sign-in names. */
export async function useKey(tx: Tx, license: License, lab: { id: string; code: string }, actor: string, cabinPasswordHash: string | null) {
  const limit = (await cabinLimitOf(lab.id, tx)) + license.cabins;
  if (limit > MAX_CABINS_PER_LAB) throw new Refusal('TOO_MANY_CABINS');
  // The conditions are repeated here: of two people with the same key only one gets through.
  const used = await tx.license.updateMany({
    where: { id: license.id, activatedAt: null, blockedAt: null, OR: [{ labId: null }, { labId: lab.id }] },
    data: { labId: lab.id, activatedAt: new Date(), activatedBy: actor },
  });
  if (used.count !== 1) throw new Refusal('KEY_USED');
  await tx.licenseEvent.create({ data: { licenseId: license.id, action: 'ACTIVATED', actor, detail: `Cabins 1-${limit}` } });

  const missing = await missingCabins(lab.id, limit, tx);
  if (missing.length === 0) return [];
  if (!cabinPasswordHash) throw new Refusal('PASSWORD_NEEDED');
  const names = missing.map((n) => cabinUsername(lab, n));
  const taken = new Set((await tx.user.findMany({ where: { username: { in: names } }, select: { username: true } })).map((u) => u.username));
  const accounts = missing.map((n, i) => ({
    // Taken by an account that was moved to another cabin: "cabin07b".
    labId: lab.id, username: taken.has(names[i]) ? `${names[i]}b` : names[i], name: cabinName(n),
    passwordHash: cabinPasswordHash, role: 'STUDENT', cabinNumber: n,
  }));
  await tx.user.createMany({ data: accounts });
  return accounts.map((a) => a.username);
}
