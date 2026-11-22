import { Request, Response, NextFunction } from 'express';
import { DecodedIdToken } from 'firebase-admin/auth';
import { adminAuth } from '../lib/firebase-admin.ts';
import { upsertUserFromAuth } from '../db/queries.ts';
import type { DbUserProfile, UserRole } from '../types/comic.ts';

export interface AuthRequest extends Request {
  user?: DecodedIdToken;
  dbUser?: DbUserProfile;
}

export const requireAuth = async (
  req: AuthRequest,
  res: Response,
  next: NextFunction,
) => {
  const authHeader = req.headers.authorization;
  if (!authHeader || !authHeader.startsWith('Bearer ')) {
    return res.status(401).json({ error: 'Autentikasi diperlukan (Bearer token tidak ditemukan).' });
  }

  const token = authHeader.slice('Bearer '.length).trim();
  if (!token) {
    return res.status(401).json({ error: 'Token autentikasi kosong.' });
  }

  try {
    const decoded = await adminAuth.verifyIdToken(token);
    req.user = decoded;
    const displayName =
      (typeof decoded.name === 'string' && decoded.name.trim()) ||
      (decoded.email ? decoded.email.split('@')[0] : 'Reader');
    const syncedUser = await upsertUserFromAuth(
      decoded.uid,
      decoded.email || `${decoded.uid}@inkframe.local`,
      displayName,
    );
    req.dbUser = syncedUser;
    next();
  } catch (error) {
    console.error('Firebase token verification error:', error);
    return res.status(401).json({ error: 'Sesi login tidak valid atau telah kedaluwarsa.' });
  }
};

export const optionalAuth = async (
  req: AuthRequest,
  _res: Response,
  next: NextFunction,
) => {
  const authHeader = req.headers.authorization;
  if (!authHeader || !authHeader.startsWith('Bearer ')) {
    return next();
  }

  const token = authHeader.slice('Bearer '.length).trim();
  if (!token) {
    return next();
  }

  try {
    const decoded = await adminAuth.verifyIdToken(token);
    req.user = decoded;
    const displayName =
      (typeof decoded.name === 'string' && decoded.name.trim()) ||
      (decoded.email ? decoded.email.split('@')[0] : 'Reader');
    req.dbUser = await upsertUserFromAuth(
      decoded.uid,
      decoded.email || `${decoded.uid}@inkframe.local`,
      displayName,
    );
  } catch {
    // Allow unauthenticated read fallback if optional token expired
  }
  next();
};

export const requireRole = (...allowedRoles: UserRole[]) => {
  return (req: AuthRequest, res: Response, next: NextFunction) => {
    if (!req.dbUser) {
      return res.status(401).json({ error: 'Autentikasi diperlukan.' });
    }
    if (!allowedRoles.includes(req.dbUser.role)) {
      return res.status(403).json({
        error: `Akses ditolak. Peran yang dibutuhkan: ${allowedRoles.join(' atau ')}.`,
      });
    }
    next();
  };
};
