import { Router } from 'express';
import bcrypt from 'bcryptjs';
import { query, one, insert, update, exec, mapRow, uuid, now, bumpVersion, pick, withTx } from '../db';
import { authenticate, requireRoles, isSuper, type AuthedRequest } from '../auth';
import { logActivity } from '../services';
import { nameKey } from '../masterMatch';

const r = Router();
r.use(authenticate);

const HO = requireRoles('SUPER_ADMIN', 'ADMIN_HO');

/** Factory CRUD sederhana untuk tabel master. */
function crud(path: string, table: string, fields: string[], label: string, nameField: string, required: string[], bulkFields: string[], keyField: string) {
  r.post(`/${path}`, HO, async (req: AuthedRequest, res) => {
    const data = pick<any>(req.body, fields);
    for (const f of required) if (!String(data[f] ?? '').trim()) return res.status(400).json({ error: `${f} wajib diisi.` });
    const t = now();
    const row = { id: uuid(), isActive: true, ...data, createdAt: t, updatedAt: t } as any;
    if (table === 'master_cabang_pnm') row.createdByName = req.user!.displayName;
    try {
      await insert(table, row);
    } catch (e: any) {
      if (e?.code === 'ER_DUP_ENTRY') return res.status(409).json({ error: `${label} "${data[nameField]}" sudah ada.` });
      throw e;
    }
    await logActivity(req.user!, 'CREATE', table, row.id, `Menambah ${label}: ${data[nameField]}`, null, row);
    await bumpVersion();
    res.json(mapRow(await one(`SELECT * FROM ${table} WHERE id = ?`, [row.id])));
  });

  r.put(`/${path}/:id`, HO, async (req: AuthedRequest, res) => {
    const id = String(req.params.id);
    const before = await one(`SELECT * FROM ${table} WHERE id = ?`, [id]);
    if (!before) return res.status(404).json({ error: `${label} tidak ditemukan.` });
    const data = pick<any>(req.body, [...fields, 'isActive']);
    try {
      await update(table, 'id', id, { ...data, updatedAt: now() });
    } catch (e: any) {
      if (e?.code === 'ER_DUP_ENTRY') return res.status(409).json({ error: `${label} "${data[nameField]}" sudah ada.` });
      throw e;
    }
    // Sinkronkan nama denormalisasi
    if (table === 'master_branches' && data.branchName && data.branchName !== (before as any).branchName) {
      await exec('UPDATE units SET branchName = ?, bengkel = ? WHERE branchId = ?', [data.branchName, data.branchName, id]);
      await exec('UPDATE users SET branchName = ? WHERE branchId = ?', [data.branchName, id]);
      await exec('UPDATE spks SET branchName = ? WHERE branchId = ?', [data.branchName, id]);
    }
    if (table === 'master_unit_mekaar' && data.unitMekaarName && data.unitMekaarName !== (before as any).unitMekaarName) {
      await exec('UPDATE units SET unitMekaar = ? WHERE unitMekaarId = ?', [data.unitMekaarName, id]);
    }
    const after = await one(`SELECT * FROM ${table} WHERE id = ?`, [id]);
    await logActivity(req.user!, 'UPDATE', table, id, `Mengubah ${label}: ${(after as any)[nameField]}`, before, after);
    await bumpVersion();
    res.json(mapRow(after));
  });

  r.delete(`/${path}/:id`, HO, async (req: AuthedRequest, res) => {
    const id = String(req.params.id);
    const before = await one<any>(`SELECT * FROM ${table} WHERE id = ?`, [id]);
    if (!before) return res.status(404).json({ error: `${label} tidak ditemukan.` });
    if (table === 'master_branches') {
      // Hanya unit aktif di SPK yang belum dihapus (sama dengan yang terlihat di aplikasi)
      const used = await query<any>(
        `SELECT s.nomorSPK, s.statusSPK, COUNT(*) c FROM units u JOIN spks s ON s.id = u.spkId AND s.isDeleted = 0
         WHERE u.branchId = ? AND u.isDeleted = 0 GROUP BY s.id, s.nomorSPK, s.statusSPK`, [id]);
      const total = used.reduce((a, x) => a + Number(x.c), 0);
      if (total > 0) return res.status(409).json({ error: `Cabang masih memiliki ${total} unit di SPK ${used.slice(0, 5).map((x) => `${x.nomorSPK} (${x.c}${x.statusSPK ? `, ${x.statusSPK}` : ''})`).join(', ')}${used.length > 5 ? ', …' : ''}. Pindahkan/hapus unit atau SPK tersebut, atau nonaktifkan cabang.` });
    }
    await exec(`DELETE FROM ${table} WHERE id = ?`, [id]);
    await logActivity(req.user!, 'DELETE', table, id, `Menghapus ${label}: ${before[nameField]}`, before, null);
    await bumpVersion();
    res.json({ ok: true });
  });

  // Impor Excel: baris dicocokkan lewat keyField. Sel kosong = nilai lama dipertahankan.
  r.post(`/${path}/import`, HO, async (req: AuthedRequest, res) => {
    const input: any[] = Array.isArray(req.body?.rows) ? req.body.rows.slice(0, 2000) : [];
    const updateExisting = req.body?.updateExisting !== false;
    if (!input.length) return res.status(400).json({ error: 'File tidak berisi data.' });
    const errors: { row: number; error: string }[] = [];
    let created = 0, updated = 0, skipped = 0;
    const seen = new Set<string>();
    const t = now();
    await withTx(async (conn) => {
      const existing = new Map<string, any>((await query<any>(`SELECT * FROM ${table}`, [], conn)).map((x) => [nameKey(x[keyField]), x]));
      const pnmMap = new Map<string, string>((await query<any>('SELECT cabangPNM FROM master_cabang_pnm', [], conn)).map((x) => [nameKey(x.cabangPNM), x.cabangPNM]));
      for (let i = 0; i < input.length; i++) {
        const rowNo = Number(input[i]?.__row) || i + 2;
        const data: any = {};
        for (const f of fields) {
          const v = input[i]?.[f];
          if (v !== undefined && v !== null && String(v).trim() !== '') data[f] = String(v).trim();
        }
        const st = String(input[i]?.isActive ?? '').trim().toLowerCase();
        if (st) data.isActive = !/^(0|false|non|tidak|nonaktif|inactive)/.test(st);
        const missing = required.filter((f) => !data[f]);
        if (missing.length) { errors.push({ row: rowNo, error: `${missing.join(', ')} wajib diisi` }); continue; }
        const key = nameKey(data[keyField]);
        if (seen.has(key)) { errors.push({ row: rowNo, error: `${data[keyField]} muncul lebih dari sekali di file` }); continue; }
        seen.add(key);
        // Unit Mekaar: cabang PNM baru otomatis ditambahkan ke master
        if (table === 'master_unit_mekaar' && data.cabangPNM) {
          const pk = nameKey(data.cabangPNM);
          if (pnmMap.has(pk)) data.cabangPNM = pnmMap.get(pk);
          else {
            await insert('master_cabang_pnm', { id: uuid(), cabangPNM: data.cabangPNM, isActive: true, createdByName: req.user!.displayName, createdAt: t, updatedAt: t }, conn);
            pnmMap.set(pk, data.cabangPNM);
          }
        }
        const ex = existing.get(key);
        try {
          if (ex) {
            if (!updateExisting) { skipped++; continue; }
            if (keyField !== 'branchCode') delete data[keyField]; // nama baku di master dipertahankan
            await update(table, 'id', ex.id, { ...data, updatedAt: t }, conn);
            if (table === 'master_branches' && data.branchName && data.branchName !== ex.branchName) {
              await exec('UPDATE units SET branchName = ?, bengkel = ? WHERE branchId = ?', [data.branchName, data.branchName, ex.id], conn);
              await exec('UPDATE users SET branchName = ? WHERE branchId = ?', [data.branchName, ex.id], conn);
              await exec('UPDATE spks SET branchName = ? WHERE branchId = ?', [data.branchName, ex.id], conn);
            }
            updated++;
          } else {
            const row: any = { id: uuid(), isActive: true, ...data, createdAt: t, updatedAt: t };
            if (table === 'master_cabang_pnm') row.createdByName = req.user!.displayName;
            await insert(table, row, conn);
            existing.set(key, row);
            created++;
          }
        } catch (e: any) {
          if (e?.code === 'ER_DUP_ENTRY') errors.push({ row: rowNo, error: `${label} dengan nama/kode yang sama sudah ada` });
          else if (e?.code === 'ER_DATA_TOO_LONG') errors.push({ row: rowNo, error: 'Isian terlalu panjang' });
          else throw e;
        }
      }
    });
    await logActivity(req.user!, 'IMPORT', table, null, `Impor Excel ${label}: ${created} baru, ${updated} diperbarui, ${skipped} dilewati, ${errors.length} gagal`);
    if (created || updated) await bumpVersion();
    res.json({ ok: true, created, updated, skipped, errors });
  });

  /** Ambil daftar id dari body (maks. 1000) */
  const idsOf = (body: any): string[] =>
    Array.isArray(body?.ids) ? [...new Set(body.ids.map((x: any) => String(x)).filter(Boolean))].slice(0, 1000) as string[] : [];

  // Bulk edit: hanya kolom yang tidak unik (nama/kode tetap diubah satu per satu)
  r.post(`/${path}/bulk-update`, HO, async (req: AuthedRequest, res) => {
    const ids = idsOf(req.body);
    if (!ids.length) return res.status(400).json({ error: 'Pilih minimal satu data.' });
    const data = pick<any>(req.body?.data, [...bulkFields, 'isActive']);
    if (!Object.keys(data).length) return res.status(400).json({ error: 'Tidak ada kolom yang diubah.' });
    for (const k of Object.keys(data)) if (typeof data[k] === 'string') data[k] = data[k].trim() || null;
    const ph = ids.map(() => '?').join(',');
    const rows = await query<any>(`SELECT id, ${nameField} FROM ${table} WHERE id IN (${ph})`, ids);
    if (!rows.length) return res.status(404).json({ error: `${label} tidak ditemukan.` });
    const sets = Object.keys(data).map((k) => `\`${k}\` = ?`).join(', ');
    await exec(`UPDATE ${table} SET ${sets}, updatedAt = ? WHERE id IN (${rows.map(() => '?').join(',')})`,
      [...Object.values(data), now(), ...rows.map((x) => x.id)]);
    const fieldsTxt = Object.keys(data).join(', ');
    await logActivity(req.user!, 'BULK_UPDATE', table, null,
      `Edit massal ${rows.length} ${label} (${fieldsTxt}): ${rows.slice(0, 20).map((x) => x[nameField]).join(', ')}${rows.length > 20 ? ', …' : ''}`, null, { ids: rows.map((x) => x.id), data });
    await bumpVersion();
    res.json({ ok: true, updated: rows.length });
  });

  // Bulk delete: data yang masih dipakai dilewati, sisanya dihapus
  r.post(`/${path}/bulk-delete`, HO, async (req: AuthedRequest, res) => {
    const ids = idsOf(req.body);
    if (!ids.length) return res.status(400).json({ error: 'Pilih minimal satu data.' });
    const ph = ids.map(() => '?').join(',');
    const rows = await query<any>(`SELECT * FROM ${table} WHERE id IN (${ph})`, ids);
    const skipped: { name: string; reason: string }[] = [];
    let deletable = rows;
    if (table === 'master_branches') {
      const used = await query<any>(`SELECT u.branchId, COUNT(*) c FROM units u JOIN spks s ON s.id = u.spkId AND s.isDeleted = 0
        WHERE u.isDeleted = 0 AND u.branchId IN (${ph}) GROUP BY u.branchId`, ids);
      const usedMap = new Map(used.map((u) => [u.branchId, Number(u.c)]));
      deletable = rows.filter((x) => {
        const c = usedMap.get(x.id);
        if (c) skipped.push({ name: x[nameField], reason: `masih memiliki ${c} unit` });
        return !c;
      });
    }
    if (deletable.length) {
      await exec(`DELETE FROM ${table} WHERE id IN (${deletable.map(() => '?').join(',')})`, deletable.map((x) => x.id));
      await logActivity(req.user!, 'BULK_DELETE', table, null,
        `Hapus massal ${deletable.length} ${label}: ${deletable.slice(0, 20).map((x) => x[nameField]).join(', ')}${deletable.length > 20 ? ', …' : ''}`, { rows: deletable }, null);
      await bumpVersion();
    }
    res.json({ ok: true, deleted: deletable.length, skipped });
  });
}

crud('branches', 'master_branches', ['branchCode', 'branchName', 'region', 'area', 'address', 'picName', 'picPhone'], 'Cabang Bengkel', 'branchName', ['branchCode', 'branchName'],
  ['region', 'area', 'address', 'picName', 'picPhone'], 'branchCode');
crud('cabang-pnm', 'master_cabang_pnm', ['cabangPNM', 'notes'], 'Cabang PNM', 'cabangPNM', ['cabangPNM'], ['notes'], 'cabangPNM');
crud('unit-mekaar', 'master_unit_mekaar', ['unitMekaarName', 'cabangPNM', 'area', 'region', 'picMekaar', 'contactPerson'], 'Unit Mekaar', 'unitMekaarName', ['unitMekaarName'],
  ['cabangPNM', 'area', 'region', 'picMekaar', 'contactPerson'], 'unitMekaarName');

// ---------- GABUNGKAN DUPLIKAT ----------
const idList = (v: any): string[] => (Array.isArray(v) ? [...new Set<string>(v.map(String))] : []);
const blankV = (v: unknown) => v === null || v === undefined || String(v).trim() === '';

r.post('/unit-mekaar/merge', HO, async (req: AuthedRequest, res) => {
  const targetId = String(req.body?.targetId || '');
  const sourceIds = idList(req.body?.sourceIds).filter((x) => x !== targetId);
  if (!targetId || !sourceIds.length) return res.status(400).json({ error: 'Pilih data utama dan minimal satu data yang digabungkan.' });
  const out = await withTx(async (c) => {
    const target = await one<any>('SELECT * FROM master_unit_mekaar WHERE id = ?', [targetId], c);
    if (!target) throw Object.assign(new Error('Unit Mekaar utama tidak ditemukan.'), { status: 404 });
    const sources = await query<any>(`SELECT * FROM master_unit_mekaar WHERE id IN (${sourceIds.map(() => '?').join(',')})`, sourceIds, c);
    if (!sources.length) throw Object.assign(new Error('Data yang digabungkan tidak ditemukan.'), { status: 404 });
    // Lengkapi kolom kosong data utama dari data yang digabungkan
    const fill: any = {};
    for (const f of ['cabangPNM', 'area', 'region', 'picMekaar', 'contactPerson']) {
      if (blankV(target[f])) { const src = sources.find((x) => !blankV(x[f])); if (src) fill[f] = src[f]; }
    }
    if (!target.isActive && sources.some((x) => x.isActive)) fill.isActive = true;
    if (Object.keys(fill).length) await update('master_unit_mekaar', 'id', targetId, { ...fill, updatedAt: now() }, c);
    const ids = sources.map((x) => x.id); const names = sources.map((x) => x.unitMekaarName);
    const ph = (a: any[]) => a.map(() => '?').join(',');
    let moved = 0;
    for (const t of ['units', 'unit_requests']) {
      const r1: any = await exec(`UPDATE ${t} SET unitMekaarId = ?, unitMekaar = ? WHERE unitMekaarId IN (${ph(ids)}) OR (unitMekaarId IS NULL AND unitMekaar IN (${ph(names)}))`,
        [targetId, target.unitMekaarName, ...ids, ...names], c);
      if (t === 'units') moved = r1?.affectedRows ?? 0;
    }
    await exec(`DELETE FROM master_unit_mekaar WHERE id IN (${ph(ids)})`, ids, c);
    return { target, names, moved };
  }).catch((e) => { if (e?.status) return e; throw e; });
  if (out instanceof Error) return res.status((out as any).status).json({ error: out.message });
  await logActivity(req.user!, 'MERGE', 'master_unit_mekaar', targetId, `Gabungkan Unit Mekaar ${out.names.join(', ')} → ${out.target.unitMekaarName} (${out.moved} kendaraan dipindah)`);
  await bumpVersion();
  res.json({ ok: true, merged: out.names.length, movedUnits: out.moved });
});

r.post('/cabang-pnm/merge', HO, async (req: AuthedRequest, res) => {
  const targetId = String(req.body?.targetId || '');
  const sourceIds = idList(req.body?.sourceIds).filter((x) => x !== targetId);
  if (!targetId || !sourceIds.length) return res.status(400).json({ error: 'Pilih data utama dan minimal satu data yang digabungkan.' });
  const out = await withTx(async (c) => {
    const target = await one<any>('SELECT * FROM master_cabang_pnm WHERE id = ?', [targetId], c);
    if (!target) throw Object.assign(new Error('Cabang PNM utama tidak ditemukan.'), { status: 404 });
    const sources = await query<any>(`SELECT * FROM master_cabang_pnm WHERE id IN (${sourceIds.map(() => '?').join(',')})`, sourceIds, c);
    if (!sources.length) throw Object.assign(new Error('Data yang digabungkan tidak ditemukan.'), { status: 404 });
    const names = sources.map((x) => x.cabangPNM);
    const ph = names.map(() => '?').join(',');
    const r1: any = await exec(`UPDATE units SET cabangPNM = ? WHERE cabangPNM IN (${ph})`, [target.cabangPNM, ...names], c);
    const r2: any = await exec(`UPDATE master_unit_mekaar SET cabangPNM = ? WHERE cabangPNM IN (${ph})`, [target.cabangPNM, ...names], c);
    await exec(`UPDATE unit_requests SET cabangPNM = ? WHERE cabangPNM IN (${ph})`, [target.cabangPNM, ...names], c);
    if (blankV(target.notes)) { const src = sources.find((x) => !blankV(x.notes)); if (src) await update('master_cabang_pnm', 'id', targetId, { notes: src.notes }, c); }
    if (!target.isActive && sources.some((x) => x.isActive)) await update('master_cabang_pnm', 'id', targetId, { isActive: true }, c);
    await exec(`DELETE FROM master_cabang_pnm WHERE id IN (${sources.map(() => '?').join(',')})`, sources.map((x) => x.id), c);
    return { target, names, moved: r1?.affectedRows ?? 0, mekaar: r2?.affectedRows ?? 0 };
  }).catch((e) => { if (e?.status) return e; throw e; });
  if (out instanceof Error) return res.status((out as any).status).json({ error: out.message });
  await logActivity(req.user!, 'MERGE', 'master_cabang_pnm', targetId, `Gabungkan Cabang PNM ${out.names.join(', ')} → ${out.target.cabangPNM} (${out.moved} kendaraan, ${out.mekaar} unit mekaar)`);
  await bumpVersion();
  res.json({ ok: true, merged: out.names.length, movedUnits: out.moved, movedMekaar: out.mekaar });
});

// ---------- MANAJEMEN PENGGUNA ----------
const userFields = ['displayName', 'email', 'role', 'branchId', 'phone'];

async function branchInfo(branchId?: string | null) {
  if (!branchId) return { branchId: null, branchName: null, area: null, region: null };
  const b = await one<any>('SELECT * FROM master_branches WHERE id = ?', [branchId]);
  return { branchId: b?.id ?? null, branchName: b?.branchName ?? null, area: b?.area ?? null, region: b?.region ?? null };
}

const ROLES = ['SUPER_ADMIN', 'ADMIN_HO', 'ADMIN_CABANG', 'MEKANIK'];
function guardRole(actor: AuthedRequest['user'], role?: string) {
  if (role !== undefined && role !== null && !ROLES.includes(role)) return 'Role tidak valid.';
  if (role === 'SUPER_ADMIN' && !isSuper(actor)) return 'Hanya Super Admin yang dapat memberi role Super Admin.';
  return null;
}

r.post('/users', HO, async (req: AuthedRequest, res) => {
  const b = pick<any>(req.body, userFields);
  const password = String(req.body?.password || '');
  b.email = String(b.email || '').trim().toLowerCase();
  if (!b.displayName || !b.email || password.length < 6) return res.status(400).json({ error: 'Nama, email, dan password (min. 6) wajib diisi.' });
  const err = guardRole(req.user, b.role);
  if (err) return res.status(403).json({ error: err });
  if (await one('SELECT uid FROM users WHERE email = ?', [b.email])) return res.status(409).json({ error: 'Email sudah terdaftar.' });
  const t = now();
  const uid = uuid();
  await insert('users', {
    uid,
    displayName: b.displayName,
    email: b.email,
    role: b.role || 'MEKANIK',
    phone: b.phone || null,
    ...(await branchInfo(b.branchId)),
    passwordHash: await bcrypt.hash(password, 10),
    isActive: true,
    accountStatus: 'ACTIVE',
    approvedAt: t,
    approvedBy: req.user!.displayName,
    createdAt: t,
    updatedAt: t,
  });
  await logActivity(req.user!, 'CREATE_USER', 'users', uid, `Membuat pengguna ${b.displayName} (${b.role})`);
  await bumpVersion();
  res.json({ ok: true });
});

r.put('/users/:uid', HO, async (req: AuthedRequest, res) => {
  const uid = String(req.params.uid);
  const before = await one<any>('SELECT * FROM users WHERE uid = ?', [uid]);
  if (!before) return res.status(404).json({ error: 'Pengguna tidak ditemukan.' });
  if (before.role === 'SUPER_ADMIN' && !isSuper(req.user)) return res.status(403).json({ error: 'Tidak dapat mengubah Super Admin.' });
  const b = pick<any>(req.body, userFields);
  const err = guardRole(req.user, b.role);
  if (err) return res.status(403).json({ error: err });
  if (b.email) b.email = String(b.email).trim().toLowerCase();
  const data: any = { ...b, updatedAt: now() };
  if ('branchId' in b) Object.assign(data, await branchInfo(b.branchId));
  try {
    await update('users', 'uid', uid, data);
  } catch (e: any) {
    if (e?.code === 'ER_DUP_ENTRY') return res.status(409).json({ error: 'Email sudah dipakai pengguna lain.' });
    throw e;
  }
  await logActivity(req.user!, 'UPDATE_USER', 'users', uid, `Mengubah pengguna ${before.displayName}`);
  await bumpVersion();
  res.json({ ok: true });
});

r.post('/users/:uid/status', HO, async (req: AuthedRequest, res) => {
  const uid = String(req.params.uid);
  const action = String(req.body?.action || '');
  const u = await one<any>('SELECT * FROM users WHERE uid = ?', [uid]);
  if (!u) return res.status(404).json({ error: 'Pengguna tidak ditemukan.' });
  if (u.uid === req.user!.uid) return res.status(400).json({ error: 'Tidak dapat mengubah status akun sendiri.' });
  if (u.role === 'SUPER_ADMIN' && !isSuper(req.user)) return res.status(403).json({ error: 'Tidak dapat mengubah Super Admin.' });
  const t = now();
  const by = req.user!.displayName;
  let data: any;
  switch (action) {
    case 'APPROVE': {
      data = { accountStatus: 'ACTIVE', isActive: true, approvedAt: t, approvedBy: by, rejectionReason: null };
      if (req.body?.role) {
        const err = guardRole(req.user, req.body.role);
        if (err) return res.status(403).json({ error: err });
        data.role = req.body.role;
      }
      if (req.body?.branchId !== undefined) Object.assign(data, await branchInfo(req.body.branchId));
      break;
    }
    case 'REJECT':
      data = { accountStatus: 'REJECTED', isActive: false, rejectedAt: t, rejectedBy: by, rejectionReason: req.body?.reason || null };
      break;
    case 'DEACTIVATE':
      data = { accountStatus: 'INACTIVE', isActive: false };
      break;
    case 'ACTIVATE':
      data = { accountStatus: 'ACTIVE', isActive: true };
      break;
    default:
      return res.status(400).json({ error: 'Aksi tidak dikenal.' });
  }
  await update('users', 'uid', uid, { ...data, updatedAt: t });
  await logActivity(req.user!, `USER_${action}`, 'users', uid, `${action} akun ${u.displayName}`);
  await bumpVersion();
  res.json({ ok: true });
});

r.post('/users/:uid/reset-password', HO, async (req: AuthedRequest, res) => {
  const uid = String(req.params.uid);
  const pw = String(req.body?.password || '');
  if (pw.length < 6) return res.status(400).json({ error: 'Password baru minimal 6 karakter.' });
  const u = await one<any>('SELECT * FROM users WHERE uid = ?', [uid]);
  if (!u) return res.status(404).json({ error: 'Pengguna tidak ditemukan.' });
  if (u.role === 'SUPER_ADMIN' && !isSuper(req.user)) return res.status(403).json({ error: 'Tidak dapat mengubah Super Admin.' });
  await update('users', 'uid', uid, { passwordHash: await bcrypt.hash(pw, 10), updatedAt: now() });
  await logActivity(req.user!, 'RESET_PASSWORD', 'users', uid, `Reset password ${u.displayName}`);
  await bumpVersion(); // perangkat yang masih login langsung memeriksa sesinya lalu keluar
  res.json({ ok: true });
});

r.delete('/users/:uid', requireRoles('SUPER_ADMIN'), async (req: AuthedRequest, res) => {
  const uid = String(req.params.uid);
  if (uid === req.user!.uid) return res.status(400).json({ error: 'Tidak dapat menghapus akun sendiri.' });
  const u = await one<any>('SELECT * FROM users WHERE uid = ?', [uid]);
  if (!u) return res.status(404).json({ error: 'Pengguna tidak ditemukan.' });
  await exec('DELETE FROM users WHERE uid = ?', [uid]);
  await logActivity(req.user!, 'DELETE_USER', 'users', uid, `Menghapus pengguna ${u.displayName}`);
  await bumpVersion();
  res.json({ ok: true });
});

// ---------- AKSI MASSAL PENGGUNA ----------
/** Ambil pengguna target aksi massal; akun sendiri & Super Admin (bagi non-Super) dilewati. */
async function bulkTargets(req: AuthedRequest) {
  const uids: string[] = Array.isArray(req.body?.uids) ? [...new Set<string>(req.body.uids.map(String))].slice(0, 1000) : [];
  if (!uids.length) return { rows: [] as any[], skipped: [] as { name: string; reason: string }[] };
  const all = await query<any>(`SELECT * FROM users WHERE uid IN (${uids.map(() => '?').join(',')})`, uids);
  const skipped: { name: string; reason: string }[] = [];
  const rows = all.filter((u) => {
    if (u.uid === req.user!.uid) { skipped.push({ name: u.displayName, reason: 'akun Anda sendiri' }); return false; }
    if (u.role === 'SUPER_ADMIN' && !isSuper(req.user)) { skipped.push({ name: u.displayName, reason: 'Super Admin' }); return false; }
    return true;
  });
  return { rows, skipped };
}
const namesOf = (rows: any[]) => rows.slice(0, 20).map((u) => u.displayName).join(', ') + (rows.length > 20 ? ', …' : '');

// Ubah role dan/atau cabang banyak pengguna sekaligus
r.post('/users/bulk-update', HO, async (req: AuthedRequest, res) => {
  const { rows, skipped } = await bulkTargets(req);
  if (!rows.length) return res.status(400).json({ error: 'Tidak ada pengguna yang bisa diubah.', skipped });
  const d = req.body?.data || {};
  const data: any = {};
  if (d.role) {
    const err = guardRole(req.user, d.role);
    if (err) return res.status(403).json({ error: err });
    data.role = d.role;
  }
  if ('branchId' in d) Object.assign(data, await branchInfo(d.branchId || null));
  if (!Object.keys(data).length) return res.status(400).json({ error: 'Tidak ada kolom yang diubah.' });
  const sets = Object.keys(data).map((k) => `\`${k}\` = ?`).join(', ');
  await exec(`UPDATE users SET ${sets}, updatedAt = ? WHERE uid IN (${rows.map(() => '?').join(',')})`,
    [...Object.values(data), now(), ...rows.map((u) => u.uid)]);
  await logActivity(req.user!, 'BULK_UPDATE_USER', 'users', null, `Edit massal ${rows.length} pengguna (${Object.keys(data).filter((k) => k === 'role' || k === 'branchName').join(', ')}): ${namesOf(rows)}`, null, { uids: rows.map((u) => u.uid), data });
  await bumpVersion();
  res.json({ ok: true, updated: rows.length, skipped });
});

// Setujui / aktifkan / nonaktifkan banyak pengguna
r.post('/users/bulk-status', HO, async (req: AuthedRequest, res) => {
  const action = String(req.body?.action || '');
  const t = now();
  const by = req.user!.displayName;
  const map: Record<string, any> = {
    APPROVE: { accountStatus: 'ACTIVE', isActive: 1, approvedAt: t, approvedBy: by, rejectionReason: null },
    ACTIVATE: { accountStatus: 'ACTIVE', isActive: 1 },
    DEACTIVATE: { accountStatus: 'INACTIVE', isActive: 0 },
  };
  const data = map[action];
  if (!data) return res.status(400).json({ error: 'Aksi tidak dikenal.' });
  const { rows, skipped } = await bulkTargets(req);
  if (!rows.length) return res.status(400).json({ error: 'Tidak ada pengguna yang bisa diubah.', skipped });
  const sets = Object.keys(data).map((k) => `\`${k}\` = ?`).join(', ');
  await exec(`UPDATE users SET ${sets}, updatedAt = ? WHERE uid IN (${rows.map(() => '?').join(',')})`,
    [...Object.values(data), t, ...rows.map((u) => u.uid)]);
  await logActivity(req.user!, `BULK_USER_${action}`, 'users', null, `${action} massal ${rows.length} akun: ${namesOf(rows)}`);
  await bumpVersion();
  res.json({ ok: true, updated: rows.length, skipped });
});

r.post('/users/bulk-delete', requireRoles('SUPER_ADMIN'), async (req: AuthedRequest, res) => {
  const { rows, skipped } = await bulkTargets(req);
  if (!rows.length) return res.status(400).json({ error: 'Tidak ada pengguna yang bisa dihapus.', skipped });
  await exec(`DELETE FROM users WHERE uid IN (${rows.map(() => '?').join(',')})`, rows.map((u) => u.uid));
  await logActivity(req.user!, 'BULK_DELETE_USER', 'users', null, `Hapus massal ${rows.length} pengguna: ${namesOf(rows)}`);
  await bumpVersion();
  res.json({ ok: true, deleted: rows.length, skipped });
});

// Impor pengguna dari Excel (dicocokkan lewat email)
const ROLE_ALIASES: Record<string, string> = {
  'super admin': 'SUPER_ADMIN', super_admin: 'SUPER_ADMIN', 'admin ho': 'ADMIN_HO', admin_ho: 'ADMIN_HO', admin: 'ADMIN_HO',
  'admin cabang': 'ADMIN_CABANG', admin_cabang: 'ADMIN_CABANG', mekanik: 'MEKANIK', mechanic: 'MEKANIK',
};
r.post('/users/import', HO, async (req: AuthedRequest, res) => {
  const input: any[] = Array.isArray(req.body?.rows) ? req.body.rows.slice(0, 1000) : [];
  const updateExisting = req.body?.updateExisting !== false;
  if (!input.length) return res.status(400).json({ error: 'File tidak berisi data.' });
  const errors: { row: number; error: string }[] = [];
  let created = 0, updated = 0, skipped = 0;
  const branches = await query<any>('SELECT * FROM master_branches');
  const findBranch = (v: string) => {
    const k = v.trim().toLowerCase();
    return branches.find((b) => String(b.branchCode).toLowerCase() === k || String(b.branchName).toLowerCase() === k);
  };
  const existing = new Map<string, any>((await query<any>('SELECT * FROM users')).map((u) => [String(u.email).toLowerCase(), u]));
  const seen = new Set<string>();
  const t = now();
  for (let i = 0; i < input.length; i++) {
    const x = input[i] || {};
    const rowNo = Number(x.__row) || i + 2;
    const str = (k: string) => String(x[k] ?? '').trim();
    const email = str('email').toLowerCase();
    const displayName = str('displayName');
    if (!email || !displayName) { errors.push({ row: rowNo, error: 'Nama dan email wajib diisi' }); continue; }
    if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) { errors.push({ row: rowNo, error: `Email "${email}" tidak valid` }); continue; }
    if (seen.has(email)) { errors.push({ row: rowNo, error: `${email} muncul lebih dari sekali di file` }); continue; }
    seen.add(email);
    let role: string | undefined;
    if (str('role')) {
      role = ROLE_ALIASES[str('role').toLowerCase()] || (['SUPER_ADMIN', 'ADMIN_HO', 'ADMIN_CABANG', 'MEKANIK'].includes(str('role').toUpperCase()) ? str('role').toUpperCase() : undefined);
      if (!role) { errors.push({ row: rowNo, error: `Role "${str('role')}" tidak dikenal` }); continue; }
      const gErr = guardRole(req.user, role);
      if (gErr) { errors.push({ row: rowNo, error: gErr }); continue; }
    }
    let branch: any = undefined;
    if (str('branch')) {
      branch = findBranch(str('branch'));
      if (!branch) { errors.push({ row: rowNo, error: `Cabang "${str('branch')}" tidak ditemukan` }); continue; }
    }
    const bi = branch ? { branchId: branch.id, branchName: branch.branchName, area: branch.area ?? null, region: branch.region ?? null } : {};
    const ex = existing.get(email);
    if (ex) {
      if (!updateExisting) { skipped++; continue; }
      if (ex.uid === req.user!.uid) { errors.push({ row: rowNo, error: 'Akun Anda sendiri tidak diubah lewat impor' }); continue; }
      if (ex.role === 'SUPER_ADMIN' && !isSuper(req.user)) { errors.push({ row: rowNo, error: 'Tidak dapat mengubah Super Admin' }); continue; }
      const data: any = { displayName, ...bi, updatedAt: t };
      if (role) data.role = role;
      if (str('phone')) data.phone = str('phone');
      await update('users', 'uid', ex.uid, data);
      updated++;
    } else {
      const pw = str('password');
      if (pw.length < 6) { errors.push({ row: rowNo, error: 'Password awal wajib diisi (min. 6 karakter) untuk pengguna baru' }); continue; }
      const uid = uuid();
      await insert('users', {
        uid, displayName, email, role: role || 'MEKANIK', phone: str('phone') || null,
        branchId: null, branchName: null, area: null, region: null, ...bi,
        passwordHash: await bcrypt.hash(pw, 10), isActive: true, accountStatus: 'ACTIVE',
        approvedAt: t, approvedBy: req.user!.displayName, createdAt: t, updatedAt: t,
      });
      existing.set(email, { uid, email });
      created++;
    }
  }
  await logActivity(req.user!, 'IMPORT_USERS', 'users', null, `Impor Excel pengguna: ${created} baru, ${updated} diperbarui, ${skipped} dilewati, ${errors.length} gagal`);
  if (created || updated) await bumpVersion();
  res.json({ ok: true, created, updated, skipped, errors });
});

// ---------- TEMPLATE MAPPING IMPOR ----------
r.post('/import-mappings', HO, async (req: AuthedRequest, res) => {
  const name = String(req.body?.name || '').trim();
  const mapping = req.body?.mapping;
  if (!name || !mapping || typeof mapping !== 'object') return res.status(400).json({ error: 'Nama & mapping wajib diisi.' });
  const existing = await one<any>('SELECT id FROM import_mappings WHERE name = ?', [name]);
  const t = now();
  if (existing) await update('import_mappings', 'id', existing.id, { mapping, updatedAt: t });
  else await insert('import_mappings', { id: uuid(), name, mapping, createdBy: req.user!.displayName, createdAt: t, updatedAt: t });
  await bumpVersion();
  res.json({ ok: true });
});

r.delete('/import-mappings/:id', HO, async (req, res) => {
  await exec('DELETE FROM import_mappings WHERE id = ?', [String(req.params.id)]);
  await bumpVersion();
  res.json({ ok: true });
});

export default r;
