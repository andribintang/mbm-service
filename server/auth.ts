import type { Request, Response, NextFunction } from 'express';
import crypto from 'node:crypto';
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
  /** Super Admin asli bila sesi ini adalah impersonasi ("Login sebagai"). */
  impersonator?: User;
}

/** Sesi impersonasi sengaja dibuat singkat. */
export const IMPERSONATE_EXPIRES = '2h';

/**
 * Sidik password di dalam token: begitu password direset/diganti, semua token lama akun itu tidak berlaku.
 * Token yang terbit sebelum fitur ini tidak punya sidik dan tetap sah sampai kedaluwarsa (maks. 7 hari).
 */
const pwMark = (passwordHash: string) => crypto.createHmac('sha256', SECRET).update(passwordHash).digest('base64url').slice(0, 16);
async function currentMark(uid: string) {
  const row = await one<{ passwordHash: string }>('SELECT passwordHash FROM users WHERE uid = ?', [uid]);
  return pwMark(row?.passwordHash || '');
}
export const signToken = async (uid: string) => jwt.sign({ uid, pw: await currentMark(uid) }, SECRET, { expiresIn: EXPIRES });
/** Terikat ke password Super Admin, bukan password akun yang dimasuki. */
export const signImpersonationToken = async (targetUid: string, superUid: string) =>
  jwt.sign({ uid: targetUid, imp: superUid, pw: await currentMark(superUid) }, SECRET, { expiresIn: IMPERSONATE_EXPIRES });

class SessionError extends Error {}

/** `mark`: sidik password dari token; undefined = tidak diperiksa. */
async function loadActiveUser(uid: string, mark?: string) {
  const row = await one('SELECT * FROM users WHERE uid = ?', [uid]);
  if (!row) return null;
  if (mark !== undefined && mark !== pwMark(row.passwordHash)) throw new SessionError('password sudah diganti');
  const user = mapRow<User & { passwordHash?: string }>(row);
  delete user.passwordHash;
  return user as User;
}
const isUsable = (u: User) => !!u.isActive && u.accountStatus === 'ACTIVE';

export const isHO = (u?: User) => !!u && ['SUPER_ADMIN', 'ADMIN_HO', 'ADMIN'].includes(u.role);
export const isSuper = (u?: User) => u?.role === 'SUPER_ADMIN';
export const isAdmin = (u?: User) => !!u && u.role !== 'MEKANIK';

export async function authenticate(req: AuthedRequest, res: Response, next: NextFunction) {
  const h = req.headers.authorization || '';
  const token = h.startsWith('Bearer ') ? h.slice(7) : null;
  if (!token) return res.status(401).json({ error: 'Silakan login terlebih dahulu.' });
  try {
    const payload = jwt.verify(token, SECRET) as { uid: string; imp?: string; pw?: string };
    let impersonator: User | null = null;
    if (payload.imp) {
      // Impersonasi hanya sah selama Super Admin asli masih aktif & tetap Super Admin
      impersonator = await loadActiveUser(payload.imp, payload.pw);
      if (!impersonator || !isUsable(impersonator) || impersonator.role !== 'SUPER_ADMIN') {
        return res.status(401).json({ error: 'Sesi "Login sebagai" tidak berlaku lagi. Silakan login ulang.' });
      }
    }
    const user = await loadActiveUser(payload.uid, payload.imp ? undefined : payload.pw);
    if (!user) return res.status(401).json({ error: 'Akun tidak ditemukan.' });
    if (!isUsable(user)) {
      if (impersonator) return res.status(401).json({ error: 'Akun yang Anda masuki sudah tidak aktif. Silakan login ulang.' });
      return res.status(403).json({ error: 'Akun Anda tidak aktif.' });
    }
    if (impersonator) {
      user.impersonatedBy = { uid: impersonator.uid, displayName: impersonator.displayName };
      req.impersonator = impersonator;
    }
    req.user = user;
    next();
  } catch (e) {
    // Database sesaat tidak menjawab bukan berarti sesi habis: jangan keluarkan pengguna
    if (!(e instanceof SessionError || e instanceof jwt.JsonWebTokenError)) {
      console.error('[auth]', e);
      return res.status(503).json({ error: 'Server sedang sibuk, coba lagi sebentar.' });
    }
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
