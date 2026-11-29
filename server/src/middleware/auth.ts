import { Request, Response, NextFunction } from 'express';
import jwt from 'jsonwebtoken';
import { prisma } from '../prisma.js';

const JWT_SECRET = process.env.JWT_SECRET || 'arabic_lab_super_secret_jwt_key_2026';

export interface AuthRequest extends Request {
  user?: {
    id: string;
    username: string;
    role: string;
    cabinNumber?: number | null;
  };
}

export async function authenticateToken(req: AuthRequest, res: Response, next: NextFunction) {
  const authHeader = req.headers['authorization'];
  const token = authHeader && authHeader.split(' ')[1];

  if (!token) {
    return res.status(401).json({ error: 'Access token required' });
  }

  try {
    let decoded: any;
    try {
      decoded = jwt.verify(token, JWT_SECRET);
    } catch {
      return res.status(403).json({ error: 'Invalid or expired token' });
    }
    const row = await prisma.user.findUnique({ where: { id: String(decoded?.id || '') }, select: { id: true, isActive: true } });
    if (!row || row.isActive === false) {
      return res.status(401).json({ error: 'ACCOUNT_DISABLED' });
    }
    req.user = decoded;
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
