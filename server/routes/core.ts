import { Router } from 'express';
import bcrypt from 'bcryptjs';
import { query, one, insert, update, mapRow, mapRows, uuid, now, bumpVersion, getVersion, pick, exec } from '../db';
import { authenticate, signToken, signImpersonationToken, isHO, requireRoles, type AuthedRequest } from '../auth';
import { logActivity, notify } from '../services';
import type { User } from '../../src/types';
import { loadExtras } from './extras';
import { cachedJson, sendSnapshot, type RawSnapshot } from '../snapshot';

const r = Router();

const publicUser = (row: any): User => {
  const u = mapRow<any>(row);
  delete u.passwordHash;
  return u;
};

// ---------- AUTH ----------
/**
 * Batasi tebak password: maks. 8 gagal per email dalam 15 menit.
 * Dihitung per email (bukan IP) karena semua request lewat Cloudflare + nginx.
 */
const LOGIN_MAX_FAIL = 8;
const LOGIN_WINDOW_MS = 15 * 60 * 1000;
const loginFails = new Map<string, { n: number; until: number }>();
function loginBlocked(email: string) {
  const f = loginFails.get(email);
  if (!f) return 0;
  if (Date.now() > f.until) { loginFails.delete(email); return 0; }
  return f.n >= LOGIN_MAX_FAIL ? Math.ceil((f.until - Date.now()) / 60000) : 0;
}
function loginFailed(email: string) {
  const f = loginFails.get(email);
  if (!f || Date.now() > f.until) loginFails.set(email, { n: 1, until: Date.now() + LOGIN_WINDOW_MS });
  else f.n++;
  if (loginFails.size > 10000) loginFails.clear(); // jaga memori
}

r.post('/auth/login', async (req, res) => {
  const email = String(req.body?.email || '').trim().toLowerCase();
  const password = String(req.body?.password || '');
  const wait = loginBlocked(email);
  if (wait) return res.status(429).json({ error: `Terlalu banyak percobaan login gagal. Coba lagi dalam ${wait} menit.` });
  const row = await one<any>('SELECT * FROM users WHERE email = ?', [email]);
  if (!row || !(await bcrypt.compare(password, row.passwordHash))) {
    loginFailed(email);
    return res.status(401).json({ error: 'Email atau password salah.' });
  }
  loginFails.delete(email);
  const status = row.accountStatus;
  if (status === 'PENDING_APPROVAL') return res.status(403).json({ error: 'Akun Anda masih menunggu persetujuan Admin HO.' });
  if (status === 'REJECTED') return res.status(403).json({ error: `Pendaftaran akun ditolak${row.rejectionReason ? ': ' + row.rejectionReason : '.'}` });
  if (status === 'INACTIVE' || !row.isActive) return res.status(403).json({ error: 'Akun Anda dinonaktifkan. Hubungi Admin HO.' });
  await exec('UPDATE users SET lastLogin = ? WHERE uid = ?', [now(), row.uid]);
  const user = publicUser(row);
  await logActivity(user, 'LOGIN', 'users', user.uid, `${user.displayName} login`);
  res.json({ token: await signToken(row.uid), user });
});

r.post('/auth/register', async (req, res) => {
  const b = req.body || {};
  const email = String(b.email || '').trim().toLowerCase();
  const password = String(b.password || '');
  const displayName = String(b.displayName || '').trim();
  const role = ['ADMIN_CABANG', 'MEKANIK'].includes(b.role) ? b.role : 'MEKANIK';
  if (!email || !displayName || password.length < 6) {
    return res.status(400).json({ error: 'Nama, email, dan password (min. 6 karakter) wajib diisi.' });
  }
  if (await one('SELECT uid FROM users WHERE email = ?', [email])) {
    return res.status(409).json({ error: 'Email sudah terdaftar.' });
  }
  const branch = b.branchId ? await one<any>('SELECT * FROM master_branches WHERE id = ?', [b.branchId]) : null;
  const uid = uuid();
  const t = now();
  await insert('users', {
    uid,
    displayName,
    email,
    passwordHash: await bcrypt.hash(password, 10),
    role,
    branchId: branch?.id ?? null,
    branchName: branch?.branchName ?? null,
    area: branch?.area ?? null,
    region: branch?.region ?? null,
    phone: b.phone || null,
    isActive: false,
    accountStatus: 'PENDING_APPROVAL',
    createdAt: t,
    updatedAt: t,
  });
  await notify({
    type: 'NEW_USER_REGISTRATION',
    title: 'Pendaftaran akun baru',
    message: `${displayName} (${role}) mendaftar${branch ? ' untuk cabang ' + branch.branchName : ''} dan menunggu persetujuan.`,
    targetRoles: ['SUPER_ADMIN', 'ADMIN_HO', 'ADMIN'],
    targetMenu: 'users',
  });
  await bumpVersion();
  res.json({ ok: true, message: 'Pendaftaran berhasil. Tunggu persetujuan Admin HO sebelum login.' });
});

r.get('/auth/me', authenticate, (req: AuthedRequest, res) => res.json({ user: req.user }));

// ---------- LOGIN SEBAGAI (IMPERSONASI, KHUSUS SUPER ADMIN) ----------
r.post('/auth/impersonate/stop', authenticate, async (req: AuthedRequest, res) => {
  const sup = req.impersonator;
  if (!sup) return res.status(400).json({ error: 'Anda tidak sedang masuk sebagai pengguna lain.' });
  const target = req.user!;
  await logActivity(sup, 'IMPERSONATE_STOP', 'users', target.uid,
    `${sup.displayName} kembali ke akun Super Admin (selesai masuk sebagai ${target.displayName})`);
  res.json({ token: await signToken(sup.uid), user: sup });
});

r.post('/auth/impersonate/:uid', authenticate, async (req: AuthedRequest, res) => {
  const me = req.user!;
  if (req.impersonator) return res.status(400).json({ error: 'Kembali ke akun Super Admin dulu sebelum masuk sebagai pengguna lain.' });
  if (me.role !== 'SUPER_ADMIN') return res.status(403).json({ error: 'Hanya Super Admin yang dapat masuk sebagai pengguna lain.' });
  const row = await one<any>('SELECT * FROM users WHERE uid = ?', [req.params.uid]);
  if (!row) return res.status(404).json({ error: 'Pengguna tidak ditemukan.' });
  if (row.uid === me.uid) return res.status(400).json({ error: 'Tidak bisa masuk sebagai akun sendiri.' });
  if (row.role === 'SUPER_ADMIN') return res.status(403).json({ error: 'Tidak bisa masuk sebagai sesama Super Admin.' });
  if (!row.isActive || row.accountStatus !== 'ACTIVE') return res.status(400).json({ error: 'Hanya akun aktif yang dapat dimasuki.' });
  const target = publicUser(row);
  await logActivity(me, 'IMPERSONATE_START', 'users', target.uid,
    `${me.displayName} masuk sebagai ${target.displayName} (${target.role}${target.branchName ? ', ' + target.branchName : ''})`);
  res.json({
    token: await signImpersonationToken(target.uid, me.uid),
    user: { ...target, impersonatedBy: { uid: me.uid, displayName: me.displayName } },
  });
});

r.post('/auth/change-password', authenticate, async (req: AuthedRequest, res) => {
  if (req.impersonator) return res.status(403).json({ error: 'Password tidak bisa diganti saat "Login sebagai". Gunakan Reset Password di menu Pengguna.' });
  const { oldPassword, newPassword } = req.body || {};
  if (!newPassword || String(newPassword).length < 6) return res.status(400).json({ error: 'Password baru minimal 6 karakter.' });
  const row = await one<any>('SELECT passwordHash FROM users WHERE uid = ?', [req.user!.uid]);
  if (!row || !(await bcrypt.compare(String(oldPassword || ''), row.passwordHash))) {
    return res.status(400).json({ error: 'Password lama salah.' });
  }
  await update('users', 'uid', req.user!.uid, { passwordHash: await bcrypt.hash(String(newPassword), 10), updatedAt: now() });
  await bumpVersion(); // perangkat lain langsung memeriksa sesinya
  // Perangkat lain keluar; perangkat ini tetap masuk dengan token baru
  res.json({ ok: true, token: await signToken(req.user!.uid) });
});

r.put('/auth/profile', authenticate, async (req: AuthedRequest, res) => {
  const data = pick<any>(req.body, ['displayName', 'phone']);
  await update('users', 'uid', req.user!.uid, { ...data, updatedAt: now() });
  await bumpVersion();
  const user = publicUser(await one('SELECT * FROM users WHERE uid = ?', [req.user!.uid]));
  if (req.user!.impersonatedBy) user.impersonatedBy = req.user!.impersonatedBy;
  res.json({ user });
});

// ---------- PUBLIK ----------
r.get('/health', (_req, res) => res.json({ status: 'ok', timestamp: new Date().toISOString() }));
r.get('/version', async (_req, res) => res.json({ version: await getVersion() }));

r.get('/settings', async (_req, res) => {
  res.json(mapRow(await one('SELECT * FROM company_settings WHERE id = ?', ['general'])));
});

r.get('/branches/public', async (_req, res) => {
  res.json(await query('SELECT id, branchCode, branchName, area, region FROM master_branches WHERE isActive = 1 ORDER BY branchName'));
});

/** Data Public TV Dashboard (read-only, tanpa data pribadi PIC). */
r.get('/public/dashboard', cachedJson(async () => {
  const [spkRows, units, branches, settings] = await Promise.all([
    query('SELECT * FROM spks WHERE isDeleted = 0 ORDER BY createdAt DESC, id DESC'),
    query(
      `SELECT u.id, u.spkId, u.nomorSPK, u.stnkNoPolisi, u.namaType, u.branchId, u.branchName, u.cabangPNM, u.unitMekaar,
              u.area, u.region, u.status, u.tglSvc, u.tanggalKunjungan, u.alasanKendala, u.serviceCompletedAt
         FROM units u JOIN spks s ON s.id = u.spkId
        WHERE u.isDeleted = 0 AND s.isDeleted = 0`,
    ),
    query('SELECT id, branchCode, branchName, area, region FROM master_branches'),
    one('SELECT * FROM company_settings WHERE id = ?', ['general']),
  ]);
  const spks = (await withPool(mapRows(spkRows))).map(({ picBengkel: _pic, ...x }) => x);
  return { spks, units, branches, settings: mapRow(settings) };
}));

/** Tambahkan poolBranches (bengkel yang ditugaskan, tabel spk_branches) ke tiap SPK. */
async function withPool(spks: any[]) {
  if (!spks.length) return spks;
  const rows = await query<any>('SELECT spkId, branchId FROM spk_branches WHERE spkId IN (?)', [spks.map((x) => x.id)]);
  const m = new Map<string, string[]>();
  rows.forEach((r) => m.set(r.spkId, [...(m.get(r.spkId) || []), r.branchId]));
  return spks.map((x) => ({ ...x, poolBranches: m.get(x.id) || [] }));
}

// ---------- DATA UTAMA (ter-scope per role/cabang) ----------
r.get('/data', authenticate, async (req: AuthedRequest, res) => {
  const u = req.user!;
  const role = u.role === 'ADMIN' ? 'ADMIN_HO' : u.role;
  // Isi hanya bergantung pada role & cabang: pengguna dengan cakupan sama berbagi satu snapshot
  await sendSnapshot(req, res, isHO(u) ? role : `${role}:${u.branchId || ''}`, () => loadData(u, role));
});

async function loadData(u: User, role: string): Promise<RawSnapshot> {
  const ho = isHO(u);
  const bid = u.branchId || '__none__';
  const roleLike = `%"${role}"%`;
  // Log milik unit/SPK yang sudah dihapus tidak ikut ditampilkan (riwayat tetap tersimpan)
  const logSql = (where: string) => `SELECT l.* FROM service_logs l JOIN units u ON u.id = l.unitId AND u.isDeleted = 0
        JOIN spks s ON s.id = u.spkId AND s.isDeleted = 0 ${where} ORDER BY l.timestamp DESC, l.id DESC LIMIT 3000`;

  const [spks, units, branches, cabangPnm, unitMekaar, users, notifications, serviceLogs, settings, importMappings, extras] = await Promise.all([
    ho
      ? query('SELECT * FROM spks WHERE isDeleted = 0 ORDER BY createdAt DESC, id DESC')
      : query(
          `SELECT * FROM spks WHERE isDeleted = 0 AND (branchId = ? OR id IN (SELECT DISTINCT spkId FROM units WHERE branchId = ? AND isDeleted = 0)
             OR id IN (SELECT spkId FROM spk_branches WHERE branchId = ?))
           ORDER BY createdAt DESC, id DESC`,
          [bid, bid, bid],
        ),
    ho
      ? query('SELECT u.* FROM units u JOIN spks s ON s.id = u.spkId WHERE u.isDeleted = 0 AND s.isDeleted = 0')
      // Unit milik cabang + unit belum diambil di SPK yang ditugaskan ke cabang ini
      : query(`SELECT u.* FROM units u JOIN spks s ON s.id = u.spkId WHERE u.isDeleted = 0 AND s.isDeleted = 0
          AND (u.branchId = ? OR (u.branchId IS NULL AND u.spkId IN (SELECT spkId FROM spk_branches WHERE branchId = ?)))`, [bid, bid]),
    query('SELECT * FROM master_branches ORDER BY branchName, id'),
    query('SELECT * FROM master_cabang_pnm ORDER BY cabangPNM, id'),
    query('SELECT * FROM master_unit_mekaar ORDER BY unitMekaarName, id'),
    ho
      ? query('SELECT * FROM users ORDER BY createdAt DESC, uid DESC')
      : query('SELECT * FROM users WHERE branchId = ? ORDER BY displayName, uid', [bid]),
    ho
      ? query('SELECT * FROM notifications WHERE targetRoles LIKE ? ORDER BY createdAt DESC, id DESC LIMIT 100', [roleLike])
      : query(
          `SELECT * FROM notifications WHERE (targetBranchId IS NULL OR targetBranchId = ?) AND targetRoles LIKE ?
           ORDER BY createdAt DESC, id DESC LIMIT 100`,
          [bid, roleLike],
        ),
    ho ? query(logSql('')) : query(logSql('WHERE l.branchId = ?'), [bid]),
    one('SELECT * FROM company_settings WHERE id = ?', ['general']),
    ho ? query('SELECT * FROM import_mappings ORDER BY name, id') : [],
    loadExtras(u),
  ]);

  return {
    sections: {
      spks: await withPool(mapRows(spks)),
      units: mapRows(units),
      branches: mapRows(branches),
      cabangPnm: mapRows(cabangPnm),
      unitMekaar: mapRows(unitMekaar),
      users: users.map(publicUser),
      notifications: mapRows(notifications),
      serviceLogs: mapRows(serviceLogs),
      importMappings: mapRows(importMappings),
      ...extras,
    },
    values: { settings: mapRow(settings) },
  };
}

// ---------- NOTIFIKASI ----------
r.post('/notifications/read', authenticate, async (req: AuthedRequest, res) => {
  const ids: string[] = Array.isArray(req.body?.ids) ? req.body.ids : [];
  const uid = req.user!.uid;
  const rows = ids.length ? await query<any>('SELECT id, readBy FROM notifications WHERE id IN (?)', [ids.map(String).slice(0, 1000)]) : [];
  let changed = 0;
  for (const n of rows) {
    const readBy: string[] = (() => { try { return JSON.parse(n.readBy || '[]'); } catch { return []; } })();
    if (readBy.includes(uid)) continue;
    readBy.push(uid);
    await update('notifications', 'id', n.id, { readBy });
    changed++;
  }
  // Tidak ada yang berubah: jangan paksa semua pengguna memuat ulang data
  if (!changed) return res.json({ ok: true });
  await bumpVersion();
  res.json({ ok: true });
});

// ---------- PENGATURAN PERUSAHAAN ----------
r.put('/settings', authenticate, requireRoles('SUPER_ADMIN', 'ADMIN_HO'), async (req: AuthedRequest, res) => {
  const data = pick<any>(req.body, [
    'companyName', 'shortName', 'address', 'phone', 'email', 'website', 'description',
    'logoUrl', 'logoIconUrl', 'adminHoWhatsapp', 'publicDashboardAutoRefreshInterval',
  ]);
  if (data.publicDashboardAutoRefreshInterval !== undefined) {
    data.publicDashboardAutoRefreshInterval = Math.max(5, Math.min(3600, Number(data.publicDashboardAutoRefreshInterval) || 30));
  }
  await update('company_settings', 'id', 'general', {
    ...data,
    updatedAt: now(),
    updatedBy: req.user!.uid,
    updatedByName: req.user!.displayName,
  });
  await logActivity(req.user!, 'UPDATE_SETTINGS', 'company_settings', 'general', 'Memperbarui pengaturan perusahaan');
  await bumpVersion();
  res.json(mapRow(await one('SELECT * FROM company_settings WHERE id = ?', ['general'])));
});

// ---------- LOG ----------
/** Tanpa before/after: isinya besar dan tidak ditampilkan di Audit Trail (tetap tersimpan di database). */
const LOG_COLS = 'id, userUid, userName, role, branchId, action, entity, entityId, details, timestamp';
r.get('/logs/activity', authenticate, requireRoles('SUPER_ADMIN', 'ADMIN_HO', 'ADMIN_CABANG'), async (req: AuthedRequest, res) => {
  const u = req.user!;
  const rows = isHO(u)
    ? await query(`SELECT ${LOG_COLS} FROM activity_logs ORDER BY timestamp DESC LIMIT 2000`)
    : await query(`SELECT ${LOG_COLS} FROM activity_logs WHERE branchId = ? ORDER BY timestamp DESC LIMIT 2000`, [u.branchId]);
  res.json(mapRows(rows));
});

r.get('/logs/movement', authenticate, requireRoles('SUPER_ADMIN', 'ADMIN_HO', 'ADMIN_CABANG'), async (req: AuthedRequest, res) => {
  const u = req.user!;
  const rows = isHO(u)
    ? await query('SELECT * FROM unit_movement_logs ORDER BY changedAt DESC LIMIT 2000')
    : await query('SELECT * FROM unit_movement_logs WHERE branchId = ? ORDER BY changedAt DESC LIMIT 2000', [u.branchId]);
  res.json(mapRows(rows));
});

// ---------- BACKUP ----------
r.get('/backup', authenticate, requireRoles('SUPER_ADMIN', 'ADMIN_HO'), async (req: AuthedRequest, res) => {
  const tables = ['master_branches', 'master_cabang_pnm', 'master_unit_mekaar', 'spks', 'units', 'service_logs', 'unit_movement_logs', 'company_settings', 'import_mappings'];
  const out: Record<string, unknown> = { exportedAt: new Date().toISOString(), exportedBy: req.user!.displayName };
  for (const t of tables) out[t] = mapRows(await query(`SELECT * FROM ${t}`));
  out.users = (await query('SELECT * FROM users')).map(publicUser);
  await logActivity(req.user!, 'BACKUP_EXPORT', 'system', null, 'Mengunduh backup data JSON');
  res.setHeader('Content-Disposition', `attachment; filename="mbm-backup-${new Date().toISOString().slice(0, 10)}.json"`);
  res.json(out);
});

export default r;
