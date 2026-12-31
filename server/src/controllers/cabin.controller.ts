import { Response } from 'express';
import { prisma } from '../prisma.js';
import { AuthRequest, labOf } from '../middleware/auth.js';
import { getConnectedCabinsState } from '../socket.js';
import { emitTo, cabinRoom, staffRoom } from '../realtime.js';
import { cabinSlots, isCabinNumber } from '../labs.js';

export async function updatePermissions(req: AuthRequest, res: Response) {
  try {
    const { cabins, allowPeerCalls, allowLogout } = req.body || {};
    if (cabins !== 'ALL' && !(Array.isArray(cabins) && cabins.length > 0 && cabins.every(isCabinNumber))) {
      return res.status(400).json({ error: 'cabins must be "ALL" or an array of cabin numbers' });
    }
    const labId = labOf(req);
    const where = { labId, role: 'STUDENT', cabinNumber: cabins === 'ALL' ? { not: null } : { in: cabins as number[] } };
    const data: { allowPeerCalls?: boolean; allowLogout?: boolean } = {};
    if (allowPeerCalls !== undefined) {
      if (typeof allowPeerCalls !== 'boolean') return res.status(400).json({ error: 'allowPeerCalls must be boolean' });
      data.allowPeerCalls = allowPeerCalls;
    }
    if (allowLogout !== undefined) {
      if (typeof allowLogout !== 'boolean') return res.status(400).json({ error: 'allowLogout must be boolean' });
      data.allowLogout = allowLogout;
    }
    if (Object.keys(data).length === 0) {
      return res.status(400).json({ error: 'Nothing to update' });
    }

    await prisma.user.updateMany({ where, data });

    const updated = await prisma.user.findMany({
      where,
      orderBy: { cabinNumber: 'asc' },
      select: { cabinNumber: true, allowPeerCalls: true, allowLogout: true },
    });
    for (const u of updated) {
      emitTo(cabinRoom(labId, u.cabinNumber as number), 'cabin:permissions', {
        allowPeerCalls: u.allowPeerCalls,
        allowLogout: u.allowLogout,
      });
    }
    emitTo(staffRoom(labId), 'cabin:permissions-updated', { cabins: updated });
    return res.json({ cabins: updated });
  } catch (error: any) {
    console.error('updatePermissions error:', error);
    return res.status(500).json({ error: error.message });
  }
}

export async function listCabins(req: AuthRequest, res: Response) {
  try {
    const labId = labOf(req);
    const limit = req.user!.cabinLimit;
    const students = await prisma.user.findMany({
      where: { labId, role: 'STUDENT', cabinNumber: { not: null } },
      orderBy: { cabinNumber: 'asc' },
      select: {
        id: true,
        name: true,
        username: true,
        cabinNumber: true,
        isActive: true,
        consentGivenAt: true,
        allowPeerCalls: true,
        allowLogout: true,
      },
    });

    // Students only need the names for classmate calls: never another cabin's screen,
    // connection id or live status.
    if (req.user?.role === 'STUDENT') {
      return res.json({
        cabins: students.filter((s) => s.cabinNumber! <= limit).map((s) => ({ cabinNumber: s.cabinNumber, student: { name: s.name, cabinNumber: s.cabinNumber } })),
      });
    }

    const liveStates = getConnectedCabinsState(labId);

    const cabins = [];
    for (let i = 1; i <= cabinSlots(limit); i++) {
      const licensed = i <= limit;
      const student = students.find((s) => s.cabinNumber === i);
      // A cabin that has just lost its licence is still being disconnected: not online any more.
      const live = (licensed && liveStates[i]) || {
        online: false,
        socketId: null,
        audioLevel: 0,
        inCall: false,
        handRaised: false,
        isScreenShared: false,
        isWebcamActive: false,
        screenData: null,
      };

      cabins.push({
        cabinNumber: i,
        licensed,
        student: student || null,
        status: !licensed
          ? 'LOCKED'
          : !student?.isActive
          ? 'DISABLED'
          : live.online
          ? live.inCall
            ? 'IN_CALL'
            : 'ONLINE'
          : 'OFFLINE',
        online: live.online,
        socketId: live.socketId,
        audioLevel: live.audioLevel,
        inCall: live.inCall,
        handRaised: live.handRaised,
        isScreenShared: live.isScreenShared,
        isWebcamActive: live.isWebcamActive,
        screenData: live.screenData,
      });
    }

    return res.json({ cabins });
  } catch (error: any) {
    console.error('listCabins error:', error);
    return res.status(500).json({ error: error.message });
  }
}
