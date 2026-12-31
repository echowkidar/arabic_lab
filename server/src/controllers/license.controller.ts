import bcrypt from 'bcryptjs';
import { prisma } from '../prisma.js';
import { labOf } from '../middleware/auth.js';
import { licenseChanged } from '../socket.js';
import { cabinLimitOf, cabinSlots, MAX_CABINS_PER_LAB } from '../labs.js';
import { licenseNumber, maskLicenseKey } from '../licenseKey.js';
import { answering, findUsableKey, missingCabins, newLab, newProfessor, passwordFrom, Refusal, useKey } from '../licensing.js';
import { accountView, recordSignIn, signDeviceToken, signUserToken } from '../session.js';
import { clearAttempts, startAttempt } from '../loginLimiter.js';

// The professor's side: the lab's licence, and using a key.

async function licenseView(labId: string) {
  const [lab, licenses, cabinLimit] = await Promise.all([
    prisma.lab.findUniqueOrThrow({ where: { id: labId }, select: { id: true, name: true, code: true, department: true } }),
    prisma.license.findMany({ where: { labId, activatedAt: { not: null }, hiddenAt: null }, orderBy: { activatedAt: 'desc' } }),
    cabinLimitOf(labId),
  ]);
  const cabins = await prisma.user.findMany({
    where: { labId, role: 'STUDENT', cabinNumber: { gte: 1, lte: cabinLimit } }, orderBy: { cabinNumber: 'asc' }, select: { username: true },
  });
  return {
    lab,
    status: cabinLimit > 0 ? 'ACTIVE' : 'INACTIVE',
    validity: 'LIFETIME',
    cabinLimit,
    cabinSlots: cabinSlots(cabinLimit),
    cabinUsernames: cabins.map((c) => c.username),
    licenses: licenses.map((l) => ({
      number: licenseNumber(l.id), keyMasked: maskLicenseKey(l.key), cabins: l.cabins, status: l.blockedAt ? 'BLOCKED' : 'ACTIVE',
      issuedAt: l.issuedAt, activatedAt: l.activatedAt, activatedBy: l.activatedBy, blockReason: l.blockReason,
    })),
  };
}

/** Finds the key for a signed-in professor. Too many wrong ones in a row have to wait. */
async function keyFor(labId: string, input: unknown) {
  const attempts = `license:${labId}`;
  if (startAttempt(attempts)) throw new Refusal('TOO_MANY_TRIES');
  const license = await findUsableKey(input, labId);
  clearAttempts(attempts);
  return license;
}

export const show = answering(async (req, res) => res.json(await licenseView(labOf(req))));

/** What the key would do, before it is used. */
export const check = answering(async (req, res) => {
  const labId = labOf(req);
  const license = await keyFor(labId, req.body?.key);
  const currentLimit = await cabinLimitOf(labId);
  const newLimit = currentLimit + license.cabins;
  if (newLimit > MAX_CABINS_PER_LAB) throw new Refusal('TOO_MANY_CABINS');
  const newAccounts = (await missingCabins(labId, newLimit)).length;
  return res.json({ cabins: license.cabins, currentLimit, newLimit, newAccounts });
});

export const activate = answering(async (req, res) => {
  const labId = labOf(req);
  const license = await keyFor(labId, req.body?.key);
  const lab = await prisma.lab.findUniqueOrThrow({ where: { id: labId } });
  const cabinHash = req.body?.cabinPassword ? await bcrypt.hash(passwordFrom(req.body.cabinPassword), 10) : null;
  const createdAccounts = await prisma.$transaction((tx) => useKey(tx, license, lab, req.user!.name, cabinHash), { timeout: 15000 });
  console.log(`🔑 ${licenseNumber(license.id)} activated for "${lab.name}": ${license.cabins} cabins`);
  await licenseChanged(labId);
  return res.json({ license: await licenseView(labId), createdAccounts });
});

/**
 * A new lab starts with its first key, without an account: having an unused key is the permission.
 * Tries are not counted, because a key cannot be guessed and a count could keep others out.
 */
export const register = answering(async (req, res) => {
  const b = req.body || {};
  const license = await findUsableKey(b.key, null);
  const labData = await newLab({ name: b.labName, code: b.code, department: b.department });
  const professor = await newProfessor({ name: b.professorName, username: b.username, password: b.password });
  const cabinHash = await bcrypt.hash(passwordFrom(b.cabinPassword), 10);
  const { user, createdAccounts } = await prisma.$transaction(async (tx) => {
    const lab = await tx.lab.create({ data: { ...labData, contact: professor.name } });
    const user = await tx.user.create({ data: { ...professor, labId: lab.id }, include: { lab: true } });
    return { user, createdAccounts: await useKey(tx, license, lab, professor.name, cabinHash) };
  }, { timeout: 15000 });
  await recordSignIn(user.id, req);
  console.log(`🏛️ New lab "${labData.name}" started with ${licenseNumber(license.id)}`);
  return res.status(201).json({ token: signUserToken(user), deviceToken: signDeviceToken(user.id), user: await accountView(user), createdAccounts });
});
