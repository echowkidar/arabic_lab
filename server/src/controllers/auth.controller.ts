import { Response } from 'express';
import bcrypt from 'bcryptjs';
import { prisma } from '../prisma.js';
import { AuthRequest } from '../middleware/auth.js';
import { signUserToken, signDeviceToken, knownDevice } from '../session.js';
import { revokeUserSessions } from '../socket.js';
import { startAttempt, clearAttempts, waitMessage } from '../loginLimiter.js';

export async function login(req: AuthRequest, res: Response) {
  try {
    const { username, password, consent, deviceToken } = req.body || {};
    if (!username || !password || typeof username !== 'string' || typeof password !== 'string') {
      return res.status(400).json({ error: 'Username and password are required' });
    }

    const user = await prisma.user.findUnique({
      where: { username: username.toLowerCase().trim() },
    });

    if (!user) {
      return res.status(401).json({ error: 'Invalid username or password' });
    }

    if (!user.isActive) {
      return res.status(403).json({ error: 'This account has been disabled by the administrator' });
    }

    // Unknown browsers share one count per account. A browser that has been used for this account
    // before has its own, so nobody can lock the professor out by typing wrong passwords.
    const device = knownDevice(deviceToken, user.id);
    const attempts = `login:${user.id}${device ? `:${device}` : ''}`;
    const wait = startAttempt(attempts);
    if (wait) {
      return res.status(429).set('Retry-After', String(wait)).json({ error: waitMessage(wait) });
    }

    const isMatch = await bcrypt.compare(password, user.passwordHash);
    if (!isMatch) {
      return res.status(401).json({ error: 'Invalid username or password' });
    }
    clearAttempts(attempts);

    // Update consent if provided and not yet stored
    let consentGivenAt = user.consentGivenAt;
    if (consent && !consentGivenAt) {
      consentGivenAt = new Date();
      await prisma.user.update({
        where: { id: user.id },
        data: { consentGivenAt },
      });
    }

    // Log session
    await prisma.session.create({
      data: {
        userId: user.id,
        deviceInfo: req.headers['user-agent'] || 'Web Client',
        ipAddress: req.ip || req.socket.remoteAddress,
      },
    });

    return res.json({
      token: signUserToken(user),
      deviceToken: device ? deviceToken : signDeviceToken(user.id),
      user: {
        id: user.id,
        name: user.name,
        username: user.username,
        role: user.role,
        cabinNumber: user.cabinNumber,
        hasConsented: Boolean(consentGivenAt),
        allowPeerCalls: user.allowPeerCalls,
        allowLogout: user.allowLogout,
      },
    });
  } catch (error: any) {
    console.error('Login error:', error);
    return res.status(500).json({ error: 'Internal server error' });
  }
}

export async function giveConsent(req: AuthRequest, res: Response) {
  try {
    if (!req.user) return res.status(401).json({ error: 'Unauthorized' });
    const user = await prisma.user.update({
      where: { id: req.user.id },
      data: { consentGivenAt: new Date() },
    });
    return res.json({ success: true, consentGivenAt: user.consentGivenAt });
  } catch (error: any) {
    return res.status(500).json({ error: error.message });
  }
}

export async function me(req: AuthRequest, res: Response) {
  try {
    if (!req.user) return res.status(401).json({ error: 'Unauthorized' });
    const user = await prisma.user.findUnique({
      where: { id: req.user.id },
      select: {
        id: true,
        name: true,
        username: true,
        role: true,
        cabinNumber: true,
        isActive: true,
        consentGivenAt: true,
        createdAt: true,
        allowPeerCalls: true,
        allowLogout: true,
      },
    });
    if (!user) return res.status(404).json({ error: 'User not found' });
    return res.json({ user, hasConsented: Boolean(user.consentGivenAt) });
  } catch (error: any) {
    return res.status(500).json({ error: error.message });
  }
}

export async function changePassword(req: AuthRequest, res: Response) {
  try {
    if (!req.user) return res.status(401).json({ error: 'Unauthorized' });
    const { currentPassword, newPassword } = req.body || {};

    if (typeof newPassword !== 'string' || newPassword.length < 6) {
      return res.status(400).json({ error: 'New password must be at least 6 characters' });
    }

    const user = await prisma.user.findUnique({ where: { id: req.user.id } });
    if (!user) return res.status(404).json({ error: 'User not found' });

    const wait = startAttempt(`change:${user.id}`);
    if (wait) return res.status(429).set('Retry-After', String(wait)).json({ error: waitMessage(wait) });
    const isMatch = await bcrypt.compare(String(currentPassword || ''), user.passwordHash);
    if (!isMatch) {
      return res.status(400).json({ error: 'Current password is incorrect' });
    }
    clearAttempts(`change:${user.id}`);

    const newHash = await bcrypt.hash(newPassword, 10);
    await prisma.user.update({
      where: { id: user.id },
      data: { passwordHash: newHash },
    });
    revokeUserSessions(user.id, 'PASSWORD_CHANGED');

    return res.json({ success: true, message: 'Password updated successfully' });
  } catch (error: any) {
    return res.status(500).json({ error: error.message });
  }
}

export async function refresh(req: AuthRequest, res: Response) {
  try {
    if (!req.user) return res.status(401).json({ error: 'Unauthorized' });
    const user = await prisma.user.findUnique({ where: { id: req.user.id } });
    if (!user || !user.isActive) return res.status(401).json({ error: 'ACCOUNT_DISABLED' });
    return res.json({
      token: signUserToken(user),
      user: {
        id: user.id,
        name: user.name,
        username: user.username,
        role: user.role,
        cabinNumber: user.cabinNumber,
        hasConsented: Boolean(user.consentGivenAt),
        allowPeerCalls: user.allowPeerCalls,
        allowLogout: user.allowLogout,
      },
    });
  } catch (error: any) {
    return res.status(500).json({ error: error.message });
  }
}
