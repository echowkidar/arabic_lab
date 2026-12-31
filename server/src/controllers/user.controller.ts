import { Response } from 'express';
import bcrypt from 'bcryptjs';
import { prisma } from '../prisma.js';
import { AuthRequest, labOf } from '../middleware/auth.js';
import { revokeUserSessions } from '../socket.js';
import { clearAttempts } from '../loginLimiter.js';
import { MAX_CABINS_PER_LAB } from '../labs.js';

/** A professor manages the cabin accounts; only an admin may change professors and admins. */
function mayManage(actor: AuthRequest['user'], targetRole: string): boolean {
  return actor?.role === 'ADMIN' || targetRole === 'STUDENT';
}

const STAFF_ONLY_ADMIN = 'Only an administrator can change this account.';

export async function listUsers(req: AuthRequest, res: Response) {
  try {
    const users = await prisma.user.findMany({
      where: { labId: labOf(req) },
      orderBy: [{ role: 'asc' }, { cabinNumber: 'asc' }],
      select: {
        id: true,
        name: true,
        username: true,
        role: true,
        cabinNumber: true,
        isActive: true,
        consentGivenAt: true,
        createdAt: true,
      },
    });
    return res.json({ users });
  } catch (error: any) {
    return res.status(500).json({ error: error.message });
  }
}

export async function resetPassword(req: AuthRequest, res: Response) {
  try {
    const { userId, newPassword } = req.body || {};
    if (!userId || typeof newPassword !== 'string' || newPassword.length < 6) {
      return res.status(400).json({ error: 'User ID and minimum 6-character password required' });
    }
    const target = await prisma.user.findUnique({ where: { id: String(userId), labId: labOf(req) }, select: { role: true } });
    if (!target) return res.status(404).json({ error: 'User not found' });
    if (!mayManage(req.user, target.role)) return res.status(403).json({ error: STAFF_ONLY_ADMIN });

    const passwordHash = await bcrypt.hash(newPassword, 10);
    const updated = await prisma.user.update({
      where: { id: userId },
      data: { passwordHash },
      select: { id: true, username: true, name: true },
    });
    revokeUserSessions(updated.id, 'PASSWORD_RESET');
    clearAttempts(`login:${updated.id}`);

    return res.json({ success: true, message: `Password reset successfully for ${updated.name}` });
  } catch (error: any) {
    return res.status(500).json({ error: error.message });
  }
}

/** One new password for every cabin account of the lab. Each of their PCs is signed out, as after a single reset. */
export async function setCabinPassword(req: AuthRequest, res: Response) {
  try {
    const { newPassword } = req.body || {};
    if (typeof newPassword !== 'string' || newPassword.length < 6) {
      return res.status(400).json({ error: 'The password needs at least 6 characters.' });
    }
    const passwordHash = await bcrypt.hash(newPassword, 10);
    const cabins = await prisma.user.findMany({ where: { labId: labOf(req), role: 'STUDENT' }, select: { id: true } });
    const { count } = await prisma.user.updateMany({ where: { id: { in: cabins.map((c) => c.id) }, role: 'STUDENT' }, data: { passwordHash } });
    for (const { id } of cabins) {
      revokeUserSessions(id, 'PASSWORD_RESET');
      clearAttempts(`login:${id}`);
    }
    return res.json({ success: true, changed: count });
  } catch (error: any) {
    return res.status(500).json({ error: error.message });
  }
}

export async function toggleActive(req: AuthRequest, res: Response) {
  try {
    const { userId } = req.params;
    const user = await prisma.user.findUnique({ where: { id: userId, labId: labOf(req) } });
    if (!user) return res.status(404).json({ error: 'User not found' });
    if (!mayManage(req.user, user.role)) return res.status(403).json({ error: STAFF_ONLY_ADMIN });

    if (user.isActive) {
      if (userId === req.user?.id) {
        return res.status(409).json({ error: 'You cannot disable your own account.' });
      }
      if (user.role === 'ADMIN' || user.role === 'PROFESSOR') {
        const others = await prisma.user.count({
          where: { labId: user.labId, id: { not: userId }, isActive: true, role: { in: ['ADMIN', 'PROFESSOR'] } },
        });
        if (others === 0) {
          return res.status(409).json({ error: 'Cannot disable the last active admin/professor account.' });
        }
      }
    }

    const updated = await prisma.user.update({
      where: { id: userId },
      data: { isActive: !user.isActive },
      select: { id: true, username: true, isActive: true },
    });
    if (!updated.isActive) revokeUserSessions(updated.id, 'DISABLED');

    return res.json({ success: true, user: updated });
  } catch (error: any) {
    return res.status(500).json({ error: error.message });
  }
}

export async function updateCabin(req: AuthRequest, res: Response) {
  try {
    const { userId, cabinNumber } = req.body || {};
    const target = await prisma.user.findUnique({ where: { id: String(userId || ''), labId: labOf(req) }, select: { role: true } });
    if (!target) return res.status(404).json({ error: 'User not found' });
    if (target.role !== 'STUDENT') return res.status(400).json({ error: 'Only cabin accounts can have a cabin number.' });
    let cabin: number | null = null;
    if (cabinNumber !== null && cabinNumber !== undefined && cabinNumber !== '') {
      cabin = Number(cabinNumber);
      if (!Number.isInteger(cabin) || cabin < 1 || cabin > MAX_CABINS_PER_LAB) {
        return res.status(400).json({ error: `Cabin number must be between 1 and ${MAX_CABINS_PER_LAB}.` });
      }
      const holder = await prisma.user.findFirst({
        where: { labId: labOf(req), cabinNumber: cabin, id: { not: String(userId) } },
        select: { name: true },
      });
      if (holder) return res.status(409).json({ error: `Cabin ${cabin} is already assigned to ${holder.name}.` });
    }
    const updated = await prisma.user.update({
      where: { id: userId },
      data: { cabinNumber: cabin },
      select: { id: true, username: true, cabinNumber: true },
    });
    revokeUserSessions(updated.id, 'CABIN_CHANGED');
    return res.json({ success: true, user: updated });
  } catch (error: any) {
    if (error?.code === 'P2002') return res.status(409).json({ error: 'That cabin is already assigned to another user.' });
    if (error?.code === 'P2025') return res.status(404).json({ error: 'User not found' });
    return res.status(500).json({ error: error.message });
  }
}
