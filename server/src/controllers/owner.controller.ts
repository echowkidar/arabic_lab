import bcrypt from 'bcryptjs';
import type { Lab, License, LicenseEvent } from '@prisma/client';
import { prisma } from '../prisma.js';
import { countOnline, licenseChanged, revokeUserSessions } from '../socket.js';
import { cabinLimitOf, MAIN_LAB_ID, MAX_CABINS_PER_KEY, MAX_CABINS_PER_LAB } from '../labs.js';
import { licenseNumber, newLicenseKey } from '../licenseKey.js';
import { answering, nameFrom, newLab, newProfessor, passwordFrom, Refusal, text } from '../licensing.js';
import { clearAttempts } from '../loginLimiter.js';

// The app owner's side: labs, their professors and licence keys. What a lab does with the app
// (screens, calls, files, students) is not visible here.

const STAFF = { role: { in: ['PROFESSOR', 'ADMIN'] } };

async function labView(labId: string) {
  const lab = await prisma.lab.findUniqueOrThrow({
    where: { id: labId },
    include: {
      users: {
        where: STAFF, orderBy: { createdAt: 'asc' },
        select: { id: true, name: true, username: true, role: true, isActive: true, sessions: { orderBy: { loginAt: 'desc' }, take: 1, select: { loginAt: true } } },
      },
    },
  });
  const { users, ...rest } = lab;
  const cabinLimit = await cabinLimitOf(labId);
  return {
    ...rest,
    cabinLimit,
    onlineCabins: countOnline(labId, cabinLimit),
    professors: users.map(({ sessions, ...u }) => ({ ...u, lastLoginAt: sessions[0]?.loginAt ?? null })),
    canDelete: await isUnused(labId),
  };
}

/** Nothing was ever done in the lab: it can go without anybody losing work. */
async function isUnused(labId: string): Promise<boolean> {
  if (labId === MAIN_LAB_ID) return false;
  const [keys, cabins, media, learners, recordings, logs] = await Promise.all([
    prisma.license.count({ where: { labId, activatedAt: { not: null } } }),
    prisma.user.count({ where: { labId, role: 'STUDENT' } }),
    prisma.mediaItem.count({ where: { labId } }),
    prisma.learner.count({ where: { labId } }),
    prisma.recording.count({ where: { professor: { labId } } }),
    prisma.monitoringLog.count({ where: { professor: { labId } } }),
  ]);
  return keys + cabins + media + learners + recordings + logs === 0;
}

const withDetails = { lab: true, events: { orderBy: { at: 'asc' as const } } };
function licenseView(l: License & { lab: Lab | null; events: LicenseEvent[] }) {
  return {
    id: l.id, number: licenseNumber(l.id), key: l.key, cabins: l.cabins, note: l.note,
    status: l.blockedAt ? 'BLOCKED' : l.activatedAt ? 'ACTIVE' : 'UNUSED',
    lab: l.lab && { id: l.lab.id, name: l.lab.name, code: l.lab.code },
    issuedAt: l.issuedAt, issuedBy: l.issuedBy, activatedAt: l.activatedAt, activatedBy: l.activatedBy,
    blockedAt: l.blockedAt, blockReason: l.blockReason, hidden: Boolean(l.hiddenAt),
    events: l.events.map(({ at, action, actor, detail }) => ({ at, action, actor, detail })),
  };
}

export const overview = answering(async (_req, res) => {
  const labs = await prisma.lab.findMany({ orderBy: { createdAt: 'asc' }, select: { id: true } });
  const licenses = await prisma.license.findMany({ orderBy: { id: 'desc' }, include: withDetails });
  return res.json({
    labs: await Promise.all(labs.map((l) => labView(l.id))),
    licenses: licenses.map(licenseView),
    maxCabinsPerKey: MAX_CABINS_PER_KEY,
    maxCabinsPerLab: MAX_CABINS_PER_LAB,
  });
});

// ---- Labs ----
export const createLab = answering(async (req, res) => {
  const b = req.body || {};
  const labData = await newLab(b);
  const professor = await newProfessor({ name: b.professorName, username: b.username, password: b.password });
  const lab = await prisma.lab.create({ data: { ...labData, users: { create: professor } } });
  return res.status(201).json({ lab: await labView(lab.id) });
});

/** The short code stays: the cabins' sign-in names contain it. */
export const updateLab = answering(async (req, res) => {
  const { name, department, contact } = req.body || {};
  const id = String(req.params.id);
  if (!(await prisma.lab.findUnique({ where: { id }, select: { id: true } }))) return res.status(404).json({ error: 'Lab not found' });
  await prisma.lab.update({
    where: { id },
    data: {
      ...(name !== undefined ? { name: nameFrom(name) } : {}),
      ...(department !== undefined ? { department: text(department, 80) || null } : {}),
      ...(contact !== undefined ? { contact: text(contact, 120) || null } : {}),
    },
  });
  return res.json({ lab: await labView(id) });
});

export const deleteLab = answering(async (req, res) => {
  const id = String(req.params.id);
  if (!(await prisma.lab.findUnique({ where: { id }, select: { id: true } }))) return res.status(404).json({ error: 'Lab not found' });
  if (!(await isUnused(id))) throw new Refusal('LAB_IN_USE');
  const staff = await prisma.user.findMany({ where: { labId: id }, select: { id: true } });
  await prisma.lab.delete({ where: { id } }); // with its professors; an unused key made for it is free again
  staff.forEach((u) => revokeUserSessions(u.id, 'DISABLED'));
  return res.json({ success: true });
});

// ---- Professors ----
export const addProfessor = answering(async (req, res) => {
  const id = String(req.params.id);
  if (!(await prisma.lab.findUnique({ where: { id }, select: { id: true } }))) return res.status(404).json({ error: 'Lab not found' });
  await prisma.user.create({ data: { ...(await newProfessor(req.body || {})), labId: id } });
  return res.status(201).json({ lab: await labView(id) });
});

const findStaff = (id: unknown) => prisma.user.findFirst({ where: { id: String(id), labId: { not: null }, ...STAFF }, select: { id: true } });

export const setPassword = answering(async (req, res) => {
  const password = passwordFrom(req.body?.newPassword);
  const user = await findStaff(req.params.id);
  if (!user) return res.status(404).json({ error: 'User not found' });
  await prisma.user.update({ where: { id: user.id }, data: { passwordHash: await bcrypt.hash(password, 10) } });
  revokeUserSessions(user.id, 'PASSWORD_RESET');
  clearAttempts(`login:${user.id}`);
  return res.json({ success: true });
});

export const setActive = answering(async (req, res) => {
  const user = await findStaff(req.params.id);
  if (!user) return res.status(404).json({ error: 'User not found' });
  const isActive = req.body?.isActive === true;
  await prisma.user.update({ where: { id: user.id }, data: { isActive } });
  if (!isActive) revokeUserSessions(user.id, 'DISABLED');
  return res.json({ success: true });
});

// ---- Licence keys ----
export const issueLicense = answering(async (req, res) => {
  const { cabins, labId, note } = req.body || {};
  if (!Number.isInteger(cabins) || cabins < 1 || cabins > MAX_CABINS_PER_KEY) {
    return res.status(400).json({ error: `A key is for 1 to ${MAX_CABINS_PER_KEY} cabins.` });
  }
  if (labId && !(await prisma.lab.findUnique({ where: { id: String(labId) }, select: { id: true } }))) return res.status(404).json({ error: 'Lab not found' });
  const actor = req.user!.name;
  const license = await prisma.license.create({
    data: {
      key: newLicenseKey(), cabins, labId: labId ? String(labId) : null, note: text(note, 200) || null, issuedBy: actor,
      events: { create: { action: 'ISSUED', actor } },
    },
    include: withDetails,
  });
  return res.status(201).json({ license: licenseView(license) });
});

/** Stops a key (its cabins stop at once, nothing is deleted) or allows it again. */
export const blockLicense = answering(async (req, res) => {
  const id = Number(req.params.id);
  const blocked = req.body?.blocked;
  if (typeof blocked !== 'boolean') return res.status(400).json({ error: 'blocked must be true or false' });
  const current = Number.isInteger(id) ? await prisma.license.findUnique({ where: { id }, include: withDetails }) : null;
  if (!current) return res.status(404).json({ error: 'Licence not found' });
  if (Boolean(current.blockedAt) === blocked) return res.json({ license: licenseView(current) });
  const reason = blocked ? text(req.body?.reason, 200) || null : null;
  const license = await prisma.license.update({
    where: { id },
    data: {
      blockedAt: blocked ? new Date() : null, blockReason: reason, hiddenAt: null, // a working key is always seen
      events: { create: { action: blocked ? 'BLOCKED' : 'UNBLOCKED', actor: req.user!.name, detail: reason } },
    },
    include: withDetails,
  });
  if (license.labId && license.activatedAt) await licenseChanged(license.labId);
  return res.json({ license: licenseView(license) });
});

/** Takes a blocked key out of the list the lab sees (a key that was only a test), or puts it back. */
export const hideLicense = answering(async (req, res) => {
  const id = Number(req.params.id);
  const hidden = req.body?.hidden;
  if (typeof hidden !== 'boolean') return res.status(400).json({ error: 'hidden must be true or false' });
  const current = Number.isInteger(id) ? await prisma.license.findUnique({ where: { id }, include: withDetails }) : null;
  if (!current) return res.status(404).json({ error: 'Licence not found' });
  if (Boolean(current.hiddenAt) === hidden) return res.json({ license: licenseView(current) });
  // The condition is repeated here: a key that was just unblocked stays in sight.
  const changed = await prisma.license.updateMany({ where: { id, blockedAt: { not: null } }, data: { hiddenAt: hidden ? new Date() : null } });
  if (changed.count !== 1) return res.status(409).json({ error: 'Only a blocked key can be hidden.' });
  await prisma.licenseEvent.create({ data: { licenseId: id, action: hidden ? 'HIDDEN' : 'SHOWN', actor: req.user!.name } });
  if (current.labId && current.activatedAt) await licenseChanged(current.labId);
  return res.json({ license: licenseView(await prisma.license.findUniqueOrThrow({ where: { id }, include: withDetails })) });
});
