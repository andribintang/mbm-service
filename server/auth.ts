import type { Request, Response, NextFunction } from 'express';
import jwt from 'jsonwebtoken';
import { one, mapRow } from './db';
import type { Role, User } from '../src/types';

const SECRET = process.env.JWT_SECRET || 'dev-secret-ganti-di-produksi';
const EXPIRES = (process.env.JWT_EXPIRES_IN || '7d') as jwt.SignOptions['expiresIn'];

if (process.env.NODE_ENV === 'production' && (!process.env.JWT_SECRET || process.env.JWT_SECRET.length < 24)) {
  console.error('[FATAL] JWT_SECRET wajib diisi (min 24 karakter) di produksi.');
  process.exit(1);
}

export interface AuthedRequest extends Request {
  user?: User;
}

export const signToken = (uid: string) => jwt.sign({ uid }, SECRET, { expiresIn: EXPIRES });

export const isHO = (u?: User) => !!u && ['SUPER_ADMIN', 'ADMIN_HO', 'ADMIN'].includes(u.role);
export const isSuper = (u?: User) => u?.role === 'SUPER_ADMIN';
export const isAdmin = (u?: User) => !!u && u.role !== 'MEKANIK';

export async function authenticate(req: AuthedRequest, res: Response, next: NextFunction) {
  const h = req.headers.authorization || '';
  const token = h.startsWith('Bearer ') ? h.slice(7) : null;
  if (!token) return res.status(401).json({ error: 'Silakan login terlebih dahulu.' });
  try {
    const payload = jwt.verify(token, SECRET) as { uid: string };
    const row = await one('SELECT * FROM users WHERE uid = ?', [payload.uid]);
    if (!row) return res.status(401).json({ error: 'Akun tidak ditemukan.' });
    const user = mapRow<User & { passwordHash?: string }>(row);
    delete user.passwordHash;
    if (!user.isActive || user.accountStatus !== 'ACTIVE') {
      return res.status(403).json({ error: 'Akun Anda tidak aktif.' });
    }
    req.user = user;
    next();
  } catch {
    return res.status(401).json({ error: 'Sesi berakhir, silakan login ulang.' });
  }
}

export const requireRoles =
  (...roles: Role[]) =>
  (req: AuthedRequest, res: Response, next: NextFunction) => {
    const r = req.user?.role;
    // ADMIN (legacy) diperlakukan sama dengan ADMIN_HO
    const effective = r === 'ADMIN' ? 'ADMIN_HO' : r;
    if (!effective || !roles.includes(effective as Role)) {
      return res.status(403).json({ error: 'Anda tidak memiliki akses untuk aksi ini.' });
    }
    next();
  };

/** Admin cabang & mekanik hanya boleh mengakses unit di cabangnya. */
export function canAccessBranch(u: User, branchId?: string | null) {
  if (isHO(u)) return true;
  return !!u.branchId && u.branchId === branchId;
}
