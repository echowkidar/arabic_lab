import { Request, Response, NextFunction } from 'express';
import { SessionUser, verifyUserToken } from '../session.js';

export interface AuthRequest extends Request {
  user?: SessionUser;
}

export async function authenticateToken(req: AuthRequest, res: Response, next: NextFunction) {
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

export function requireRole(...roles: string[]) {
  return (req: AuthRequest, res: Response, next: NextFunction) => {
    if (!req.user || !roles.includes(req.user.role)) {
      return res.status(403).json({ error: 'Unauthorized: insufficient privileges' });
    }
    next();
  };
}
