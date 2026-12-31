import crypto from 'crypto';
import { Request, Response } from 'express';
import { prisma } from '../prisma.js';
import { AuthRequest } from '../middleware/auth.js';
import { signUserToken } from '../session.js';
import { endOldConnection } from '../socket.js';

// The desktop app moves between the two addresses of this server (client/src/services/labNetwork.ts). A page
// cannot read the sign-in of another address, so it takes a code along that works once and for a minute only.
const VALID_MS = 60 * 1000;
const codes = new Map<string, { userId: string; passwordHash: string; socketId: string; until: number }>();

export async function give(req: AuthRequest, res: Response) {
  try {
    const now = Date.now();
    codes.forEach((c, code) => { if (c.until < now) codes.delete(code); });
    const user = await prisma.user.findUnique({ where: { id: req.user!.id }, select: { id: true, role: true, passwordHash: true } });
    if (!user) return res.status(401).json({ error: 'ACCOUNT_DISABLED' });
    const code = crypto.randomBytes(32).toString('base64url');
    codes.set(code, { userId: user.id, passwordHash: user.passwordHash, socketId: String(req.body?.socketId || ''), until: now + VALID_MS });
    // A cabin PC may stay signed in at the address it leaves. Staff sign out in one place, so nothing may be left behind.
    return res.json({ code, staysSignedIn: user.role === 'STUDENT' });
  } catch (error: any) {
    return res.status(500).json({ error: error.message });
  }
}

export async function take(req: Request, res: Response) {
  try {
    const code = String(req.body?.code || '');
    const found = codes.get(code);
    codes.delete(code);
    const user = found && found.until >= Date.now() ? await prisma.user.findUnique({ where: { id: found.userId } }) : null;
    // A password that was changed in between has ended this sign-in too.
    if (!user || !user.isActive || user.passwordHash !== found!.passwordHash) return res.status(403).json({ error: 'Invalid or expired code' });
    endOldConnection(user.id, found!.socketId);
    return res.json({ token: signUserToken(user) });
  } catch (error: any) {
    return res.status(500).json({ error: error.message });
  }
}
