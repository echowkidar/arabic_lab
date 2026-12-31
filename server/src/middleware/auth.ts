import { Request, Response, NextFunction } from 'express';
import { SessionUser, verifyUserToken } from '../session.js';

export interface AuthRequest extends Request {
  user?: SessionUser;
}

/** Anybody signed in, also a cabin that no licence key covers: only for a page's own account. */
export async function authenticateAccount(req: AuthRequest, res: Response, next: NextFunction) {
  const authHeader = req.headers['authorization'];
  const token = authHeader && authHeader.split(' ')[1];

  if (!token) {
    return res.status(401).json({ error: 'Access token required' });
  }

  try {
    const session = await verifyUserToken(token);
    if ('error' in session) {
      return session.error === 'DISABLED'
        ? res.status(401).json({ error: 'ACCOUNT_DISABLED' })
        : res.status(403).json({ error: 'Invalid or expired token' });
    }
    req.user = session.user;
    next();
  } catch (err) {
    return res.status(500).json({ error: 'Authentication check failed' });
  }
}

/** Signed in and, for a cabin, covered by a licence key. For everything else in the app. */
export function authenticateToken(req: AuthRequest, res: Response, next: NextFunction) {
  return authenticateAccount(req, res, () => {
    if (!req.user?.licensed) return res.status(403).json({ error: 'CABIN_LOCKED', message: 'This cabin is not active yet.' });
    next();
  });
}

export function requireRole(...roles: string[]) {
  return (req: AuthRequest, res: Response, next: NextFunction) => {
    if (!req.user || !roles.includes(req.user.role)) {
      return res.status(403).json({ error: 'Unauthorized: insufficient privileges' });
    }
    next();
  };
}

/** The lab of the person asking. Every query for a lab's data has to be limited to it. */
export function labOf(req: AuthRequest): string {
  if (!req.user?.labId) throw new Error('This account belongs to no lab');
  return req.user.labId;
}
