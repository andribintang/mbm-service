import { Router } from 'express';
import { query, one, insert, update, exec, mapRow, uuid, now, bumpVersion, pick, withTx, type Conn } from '../db';
import { authenticate, requireRoles, isHO, canAccessBranch, type AuthedRequest } from '../auth';
import { ensureCabangPNM, ensureUnitMekaar, MasterCache, nameKey } from '../masterMatch';
import { logActivity, notify, recalcSPK, normalizeDate, formatPlate, addMonthsYMD } from '../services';
import type { User, UnitStatus } from '../../src/types';
import extras, { pickSpk } from './extras';

const r = Router();
r.use(authenticate);
r.use(extras);

const HO = requireRoles('SUPER_ADMIN', 'ADMIN_HO');
const ADMINS = requireRoles('SUPER_ADMIN', 'ADMIN_HO', 'ADMIN_CABANG');

const todayLocal = () => {
  const d = new Date(Date.now() + 7 * 3600 * 1000); // WIB
  return d.toISOString().slice(0, 10);
};

const UNIT_DATA_FIELDS = [
  'stnkNoPolisi', 'noRangka', 'noMesin', 'namaType', 'tahunPembuatan', 'picBengkel', 'noTelp', 'region', 'area',
  'cabangPNM', 'picMekaar', 'contactPerson', 'tglLastService', 'alamat', 'keterangan', 'isOutsideSpk', 'isAdditional',
] as const;

async function getUnit(id: string, conn?: Conn) {
  return one<any>('SELECT * FROM units WHERE id = ? AND isDeleted = 0', [id], conn);
}

async function branchFields(branchId?: string | null, conn?: Conn) {
  if (!branchId) return { branchId: null, branchName: null, bengkel: null, assignmentStatus: 'UNASSIGNED' };
  const b = await one<any>('SELECT * FROM master_branches WHERE id = ?', [branchId], conn);
  if (!b) return { branchId: null, branchName: null, bengkel: null, assignmentStatus: 'UNASSIGNED' };
  return { branchId: b.id, branchName: b.branchName, bengkel: b.branchName, assignmentStatus: 'ASSIGNED' };
}

/**
 * Terapkan perubahan status servis sesuai aturan bisnis 7.1:
 * - SUDAH SERVIS: tglSvc wajib, tanggalKunjungan dikosongkan
 * - TIDAK DAPAT DISERVIS: tglSvc WAJIB kosong, tanggalKunjungan diisi
 * - BELUM SERVIS: kedua tanggal dikosongkan
 */
async function applyStatus(
  unit: any,
  p: { status: UnitStatus; tglSvc?: string; tanggalKunjungan?: string; alasanKendala?: string; keterangan?: string; checklist?: string[]; mechanicName?: string },
  user: User,
  conn: Conn,
) {
  const t = now();
  const data: any = { status: p.status, updatedBy: user.uid, updatedByName: user.displayName, updatedAt: t };
  let action: string;
  if (p.status === 'SUDAH SERVIS') {
    data.tglSvc = normalizeDate(p.tglSvc) || todayLocal();
    data.tanggalKunjungan = '';
    data.alasanKendala = null;
    data.serviceCompletedAt = t;
    // Admin yang menginput manual dapat mencatat nama mekanik yang mengerjakan
    data.serviceCompletedBy = String(p.mechanicName || '').trim() || user.displayName;
    if (Array.isArray(p.checklist)) data.checklist = p.checklist.map(String).slice(0, 50);
    action = unit.status === 'SUDAH SERVIS' ? 'UPDATE_SERVICE' : 'SERVICE_COMPLETED';
  } else if (p.status === 'TIDAK DAPAT DISERVIS') {
    if (!p.alasanKendala) throw Object.assign(new Error('Alasan kendala wajib dipilih.'), { status: 400 });
    data.tglSvc = '';
    data.tanggalKunjungan = normalizeDate(p.tanggalKunjungan) || todayLocal();
    data.alasanKendala = p.alasanKendala;
    data.serviceCompletedAt = null;
    data.serviceCompletedBy = null;
    action = 'SERVICE_FAILED';
  } else if (p.status === 'BELUM SERVIS') {
    data.tglSvc = '';
    data.tanggalKunjungan = '';
    data.alasanKendala = null;
    data.serviceCompletedAt = null;
    data.serviceCompletedBy = null;
    data.checklist = null;
    action = 'UPDATE_SERVICE';
  } else {
    throw Object.assign(new Error('Status tidak valid.'), { status: 400 });
  }
  if (p.keterangan !== undefined) data.keterangan = p.keterangan;
  await update('units', 'id', unit.id, data, conn);
  const manualBy = p.status === 'SUDAH SERVIS' && user.role !== 'MEKANIK' ? String(p.mechanicName || '').trim() : '';
  await insert(
    'service_logs',
    {
      id: uuid(), unitId: unit.id, nomorSPK: unit.nomorSPK, stnkNoPolisi: unit.stnkNoPolisi, namaType: unit.namaType,
      unitMekaar: unit.unitMekaar, area: unit.area, branchId: unit.branchId, branchName: unit.branchName,
      statusBefore: unit.status, statusAfter: p.status, action,
      keterangan: p.status === 'TIDAK DAPAT DISERVIS' ? `${p.alasanKendala}${p.keterangan ? ' - ' + p.keterangan : ''}`
        : [manualBy && `Dikerjakan: ${manualBy} (input admin)`, p.keterangan].filter(Boolean).join(' · ') || null,
      updatedBy: user.uid, updatedByName: user.displayName, timestamp: t,
    },
    conn,
  );
  return action;
}

/** Bengkel boleh mengakses unit miliknya, atau unit tanpa cabang di SPK yang ditugaskan ke bengkelnya. */
async function canAccessUnit(u: User, unit: any, conn?: Conn) {
  if (canAccessBranch(u, unit.branchId)) return true;
  if (unit.branchId || !u.branchId) return false;
  return !!(await one('SELECT 1 AS ok FROM spk_branches WHERE spkId = ? AND branchId = ?', [unit.spkId, u.branchId], conn));
}

/**
 * Bengkel pertama yang menservis unit tanpa cabang menjadi pemiliknya (atomik: kalah cepat = ditolak).
 * Mengembalikan unit dengan data cabang terbaru.
 */
async function claimUnit(unit: any, u: User, conn: Conn) {
  if (unit.branchId || isHO(u) || !u.branchId) return unit;
  const bf = await branchFields(u.branchId, conn);
  const r = await exec('UPDATE units SET branchId = ?, branchName = ?, bengkel = ?, assignmentStatus = ? WHERE id = ? AND branchId IS NULL',
    [bf.branchId, bf.branchName, bf.bengkel, bf.assignmentStatus, unit.id], conn);
  const fresh = await getUnit(unit.id, conn);
  if (!r.affectedRows && fresh?.branchId !== u.branchId) {
    throw Object.assign(new Error(`Unit ${unit.stnkNoPolisi} sudah dikerjakan ${fresh?.branchName || 'bengkel lain'}.`), { status: 409 });
  }
  return fresh;
}

/** Simpan daftar bengkel yang ditugaskan ke SPK (replace = ganti total, selain itu ditambahkan). */
async function setSpkBranches(spkId: string, ids: unknown, replace: boolean, conn?: Conn) {
  if (!Array.isArray(ids)) return;
  const list = [...new Set(ids.map(String).filter(Boolean))];
  const valid = list.length ? (await query<any>('SELECT id FROM master_branches WHERE id IN (?)', [list], conn)).map((b) => b.id) : [];
  if (replace) await exec('DELETE FROM spk_branches WHERE spkId = ?', [spkId], conn);
  const t = now();
  for (const b of valid) await exec('INSERT IGNORE INTO spk_branches (spkId, branchId, createdAt) VALUES (?, ?, ?)', [spkId, b, t], conn);
}

/**
 * Pencari bengkel yang terakhir menservis kendaraan (cocok nopol atau no. mesin) di SPK lain.
 * Seluruh riwayat dibaca sekali, lalu dicari di memori untuk tiap baris impor.
 */
async function previousBranchFinder(spkId: string, conn?: Conn) {
  const rows = await query<any>(
    `SELECT branchId, stnkNoPolisi, noMesin FROM units WHERE branchId IS NOT NULL AND status = 'SUDAH SERVIS' AND spkId <> ?
     ORDER BY COALESCE(serviceCompletedAt, updatedAt) DESC`, [spkId], conn);
  const byPlate = new Map<string, number>(); const byMesin = new Map<string, number>();
  rows.forEach((x, i) => {
    const p = plateSqlKey(x.stnkNoPolisi); const m = String(x.noMesin || '').toUpperCase().trim();
    if (!byPlate.has(p)) byPlate.set(p, i);
    if (m && !byMesin.has(m)) byMesin.set(m, i);
  });
  return (plate: string, noMesin: string): string | undefined => {
    const i = Math.min(byPlate.get(plateSqlKey(plate)) ?? Infinity, (noMesin ? byMesin.get(noMesin) : undefined) ?? Infinity);
    return rows[i]?.branchId;
  };
}

/** Padanan REPLACE(stnkNoPolisi, ' ', '') di SQL. */
const plateSqlKey = (s: unknown) => String(s ?? '').replace(/ /g, '').toUpperCase();

/** Indeks nopol -> id unit aktif, dibaca sekali per proses massal (bukan memindai tabel units per baris). */
async function plateIndex(conn?: Conn) {
  const m = new Map<string, string[]>();
  for (const x of await query<any>('SELECT id, stnkNoPolisi FROM units WHERE isDeleted = 0', [], conn)) {
    const k = plateSqlKey(x.stnkNoPolisi);
    const l = m.get(k);
    if (l) l.push(x.id); else m.set(k, [x.id]);
  }
  return m;
}

/** Unit aktif dengan nopol ini, opsional dipersempit No. SPK / No. Mesin. */
async function unitsByPlate(idx: Map<string, string[]>, plate: string, opt: { nomorSPK?: unknown; noMesin?: unknown }, conn?: Conn) {
  const ids = idx.get(plateSqlKey(plate));
  if (!ids) return [];
  let sql = 'SELECT * FROM units WHERE isDeleted = 0 AND id IN (?)';
  const params: any[] = [ids];
  if (opt.nomorSPK) { sql += ' AND nomorSPK = ?'; params.push(String(opt.nomorSPK).trim()); }
  if (opt.noMesin) { sql += ' AND noMesin = ?'; params.push(String(opt.noMesin).toUpperCase().trim()); }
  return query<any>(sql, params, conn);
}

function httpErr(res: any, e: any) {
  if (e?.status) return res.status(e.status).json({ error: e.message });
  throw e;
}

// ---------- SPK ----------
const SPK_FIELDS = ['nomorSPK', 'tanggalSPK', 'tanggalKunjungan', 'masaBerlaku', 'branchId', 'picBengkel'];
/** Masa berlaku dalam bulan (1–6) atau null. */
const bulanOf = (v: unknown) => { const n = Math.round(Number(v)); return n >= 1 && n <= 6 ? n : null; };

r.post('/spks', HO, async (req: AuthedRequest, res) => {
  const d = pick<any>(req.body, SPK_FIELDS);
  d.nomorSPK = String(d.nomorSPK || '').trim();
  if (!d.nomorSPK) return res.status(400).json({ error: 'Nomor SPK wajib diisi.' });
  if (await one('SELECT id FROM spks WHERE nomorSPK = ?', [d.nomorSPK])) return res.status(409).json({ error: 'Nomor SPK sudah ada.' });
  const b = await branchFields(d.branchId);
  const t = now();
  const id = uuid();
  await insert('spks', {
    id, ...d, tanggalSPK: normalizeDate(d.tanggalSPK) || null, masaBerlaku: normalizeDate(d.masaBerlaku) || null,
    tanggalKunjungan: normalizeDate(d.tanggalKunjungan) || null, branchId: b.branchId, branchName: b.branchName, bengkel: b.bengkel,
    assignedBranches: b.branchId ? [b.branchId] : [], createdAt: t, updatedAt: t,
  });
  await setSpkBranches(id, req.body?.branchIds, true);
  await recalcSPK(id);
  await logActivity(req.user!, 'CREATE_SPK', 'spks', id, `Membuat SPK ${d.nomorSPK}`);
  await bumpVersion();
  res.json(mapRow(await one('SELECT * FROM spks WHERE id = ?', [id])));
});

r.put('/spks/:id', HO, async (req: AuthedRequest, res) => {
  const id = String(req.params.id);
  const before = await one<any>('SELECT * FROM spks WHERE id = ? AND isDeleted = 0', [id]);
  if (!before) return res.status(404).json({ error: 'SPK tidak ditemukan.' });
  const d = pick<any>(req.body, SPK_FIELDS.filter((f) => f !== 'nomorSPK'));
  for (const k of ['tanggalSPK', 'masaBerlaku', 'tanggalKunjungan']) if (k in d) d[k] = normalizeDate(d[k]) || null;
  if ('branchId' in d) {
    const b = await branchFields(d.branchId);
    Object.assign(d, { branchId: b.branchId, branchName: b.branchName, bengkel: b.bengkel });
  }
  await update('spks', 'id', id, { ...d, updatedAt: now() });
  if (Array.isArray(req.body?.branchIds)) { await setSpkBranches(id, req.body.branchIds, true); await recalcSPK(id); }
  await logActivity(req.user!, 'UPDATE_SPK', 'spks', id, `Mengubah SPK ${before.nomorSPK}`, before, d);
  await bumpVersion();
  res.json({ ok: true });
});

r.post('/spks/:id/extend', HO, async (req: AuthedRequest, res) => {
  const id = String(req.params.id);
  const spk = await one<any>('SELECT * FROM spks WHERE id = ? AND isDeleted = 0', [id]);
  if (!spk) return res.status(404).json({ error: 'SPK tidak ditemukan.' });
  const bulan = bulanOf(req.body?.months);
  if (!bulan) return res.status(400).json({ error: 'Pilih perpanjangan 1–6 bulan.' });
  const base = spk.masaBerlaku || spk.tanggalSPK;
  if (!base) return res.status(400).json({ error: 'Isi Tanggal SPK terlebih dahulu.' });
  const masaBerlaku = addMonthsYMD(base, bulan);
  await update('spks', 'id', id, { masaBerlaku, updatedAt: now() });
  await logActivity(req.user!, 'EXTEND_SPK', 'spks', id, `Memperpanjang SPK ${spk.nomorSPK} ${bulan} bulan: ${spk.masaBerlaku || '-'} → ${masaBerlaku}`,
    { masaBerlaku: spk.masaBerlaku }, { masaBerlaku });
  await bumpVersion();
  res.json({ ok: true, masaBerlaku });
});

r.post('/spks/:id/status', HO, async (req: AuthedRequest, res) => {
  const id = String(req.params.id);
  const spk = await one<any>('SELECT * FROM spks WHERE id = ? AND isDeleted = 0', [id]);
  if (!spk) return res.status(404).json({ error: 'SPK tidak ditemukan.' });
  const action = String(req.body?.action || '');
  const t = now();
  if (action === 'CLOSE') {
    await update('spks', 'id', id, { isClosed: true, statusSPK: 'CLOSED', closedAt: t, closedBy: req.user!.displayName, closeNotes: req.body?.notes || null, updatedAt: t });
  } else if (action === 'NON_AKTIF') {
    await update('spks', 'id', id, { isClosed: false, statusSPK: 'NON AKTIF', closeNotes: req.body?.notes || null, updatedAt: t });
  } else if (action === 'REOPEN') {
    await update('spks', 'id', id, { isClosed: false, statusSPK: 'BELUM DIMULAI', closedAt: null, closedBy: null, updatedAt: t });
    await exec('UPDATE spks SET totalUnit = -1 WHERE id = ?', [id]); // paksa rekalkulasi
    await recalcSPK(id);
  } else return res.status(400).json({ error: 'Aksi tidak dikenal.' });
  await logActivity(req.user!, `SPK_${action}`, 'spks', id, `${action} SPK ${spk.nomorSPK}${req.body?.notes ? ': ' + req.body.notes : ''}`);
  await bumpVersion();
  res.json({ ok: true });
});

/** Soft-delete (tombstone) SPK beserta unitnya — khusus Super Admin. */
r.delete('/spks/:id', requireRoles('SUPER_ADMIN'), async (req: AuthedRequest, res) => {
  const id = String(req.params.id);
  const spk = await one<any>('SELECT * FROM spks WHERE id = ? AND isDeleted = 0', [id]);
  if (!spk) return res.status(404).json({ error: 'SPK tidak ditemukan.' });
  const t = now();
  await withTx(async (c) => {
    await update('spks', 'id', id, { isDeleted: true, deletedAt: t, deletedBy: req.user!.displayName, updatedAt: t }, c);
    await exec('UPDATE units SET isDeleted = 1, updatedAt = ? WHERE spkId = ?', [t, id], c);
  });
  await logActivity(req.user!, 'DELETE_SPK', 'spks', id, `Menghapus SPK ${spk.nomorSPK} (${spk.totalUnit} unit)`);
  await bumpVersion();
  res.json({ ok: true });
});

// ---------- UNIT ----------
r.post('/units', HO, async (req: AuthedRequest, res) => {
  const d = pick<any>(req.body, [...UNIT_DATA_FIELDS, 'spkId', 'branchId', 'unitMekaarId']);
  const spk = await one<any>('SELECT * FROM spks WHERE id = ? AND isDeleted = 0', [d.spkId]);
  if (!spk) return res.status(400).json({ error: 'Pilih SPK yang valid.' });
  if (!String(d.stnkNoPolisi || '').trim()) return res.status(400).json({ error: 'No. Polisi wajib diisi.' });
  const id = uuid();
  const t = now();
  try {
    await withTx(async (c) => {
      const um = d.unitMekaarId ? await one<any>('SELECT * FROM master_unit_mekaar WHERE id = ?', [d.unitMekaarId], c) : null;
      await insert('units', {
        ...d, id, nomorSPK: spk.nomorSPK, stnkNoPolisi: formatPlate(d.stnkNoPolisi), noMesin: String(d.noMesin || '').toUpperCase().trim(),
        noRangka: String(d.noRangka || '').toUpperCase().trim(), tglLastService: normalizeDate(d.tglLastService) || null,
        ...(await branchFields(d.branchId, c)), unitMekaar: um?.unitMekaarName ?? null, unitMekaarId: um?.id ?? null,
        cabangPNM: d.cabangPNM || um?.cabangPNM || null, status: 'BELUM SERVIS', createdAt: t, updatedAt: t,
        updatedBy: req.user!.uid, updatedByName: req.user!.displayName,
      }, c);
      await recalcSPK(spk.id, c);
    });
  } catch (e: any) {
    if (e?.code === 'ER_DUP_ENTRY') return res.status(409).json({ error: 'Unit dengan No. Polisi & No. Mesin yang sama sudah ada di SPK ini.' });
    throw e;
  }
  await logActivity(req.user!, 'CREATE_UNIT', 'units', id, `Menambah unit ${formatPlate(d.stnkNoPolisi)} ke SPK ${spk.nomorSPK}`);
  await notify({ type: 'VEHICLE_DATA_CHANGED', title: 'Unit baru ditambahkan', message: `${formatPlate(d.stnkNoPolisi)} ditambahkan ke SPK ${spk.nomorSPK}`, targetRoles: ['SUPER_ADMIN', 'ADMIN_HO', 'ADMIN'], targetMenu: 'units' });
  await bumpVersion();
  res.json({ id });
});

r.put('/units/:id', ADMINS, async (req: AuthedRequest, res) => {
  const u = req.user!;
  const unit = await getUnit(String(req.params.id));
  if (!unit) return res.status(404).json({ error: 'Unit tidak ditemukan.' });
  if (!canAccessBranch(u, unit.branchId)) return res.status(403).json({ error: 'Unit bukan milik cabang Anda.' });
  if (!isHO(u)) return res.status(403).json({ error: 'Admin cabang hanya dapat mengubah status & memindahkan unit.' });
  const d = pick<any>(req.body, [...UNIT_DATA_FIELDS, 'branchId']);
  if (d.stnkNoPolisi) d.stnkNoPolisi = formatPlate(d.stnkNoPolisi);
  if (d.noMesin !== undefined) d.noMesin = String(d.noMesin || '').toUpperCase().trim();
  if (d.noRangka !== undefined) d.noRangka = String(d.noRangka || '').toUpperCase().trim();
  if (d.tglLastService !== undefined) d.tglLastService = normalizeDate(d.tglLastService) || null;
  if ('branchId' in d) Object.assign(d, await branchFields(d.branchId));
  try {
    await withTx(async (c) => {
      await update('units', 'id', unit.id, { ...d, updatedBy: u.uid, updatedByName: u.displayName, updatedAt: now() }, c);
      await recalcSPK(unit.spkId, c);
    });
  } catch (e: any) {
    if (e?.code === 'ER_DUP_ENTRY') return res.status(409).json({ error: 'Kombinasi No. Polisi & No. Mesin sudah ada di SPK ini.' });
    throw e;
  }
  await logActivity(u, 'UPDATE_UNIT', 'units', unit.id, `Mengubah data unit ${unit.stnkNoPolisi}`, unit, d);
  await bumpVersion();
  res.json({ ok: true });
});

r.delete('/units/:id', HO, async (req: AuthedRequest, res) => {
  const unit = await getUnit(String(req.params.id));
  if (!unit) return res.status(404).json({ error: 'Unit tidak ditemukan.' });
  await exec('UPDATE units SET isDeleted = 1, updatedAt = ? WHERE id = ?', [now(), unit.id]);
  await recalcSPK(unit.spkId);
  await logActivity(req.user!, 'DELETE_UNIT', 'units', unit.id, `Menghapus unit ${unit.stnkNoPolisi} dari SPK ${unit.nomorSPK}`);
  await bumpVersion();
  res.json({ ok: true });
});

/** Ubah status servis 1 unit (mekanik / admin). */
r.post('/units/:id/status', async (req: AuthedRequest, res) => {
  const u = req.user!;
  const unit = await getUnit(String(req.params.id));
  if (!unit) return res.status(404).json({ error: 'Unit tidak ditemukan.' });
  if (!(await canAccessUnit(u, unit))) return res.status(403).json({ error: unit.branchId ? `Unit sudah dikerjakan ${unit.branchName || 'bengkel lain'}.` : 'Unit bukan milik cabang Anda.' });
  const spk = await one<any>('SELECT * FROM spks WHERE id = ?', [unit.spkId]);
  if (spk && (spk.isClosed || spk.statusSPK === 'NON AKTIF') && !isHO(u)) {
    return res.status(400).json({ error: `SPK ${spk.nomorSPK} sudah ${spk.statusSPK}. Hubungi Admin HO.` });
  }
  const p = pick<any>(req.body, ['status', 'tglSvc', 'tanggalKunjungan', 'alasanKendala', 'keterangan', 'checklist', 'mechanicName']) as any;
  // Mekanik wajib mencentang item checklist yang ditandai wajib oleh Admin
  if (u.role === 'MEKANIK' && p.status === 'SUDAH SERVIS') {
    const wajib = await query<any>('SELECT itemName FROM master_checklist WHERE isActive = 1 AND isRequired = 1');
    const done = new Set<string>(Array.isArray(p.checklist) ? p.checklist : []);
    const missing = wajib.map((x) => x.itemName).filter((n) => !done.has(n));
    if (missing.length) return res.status(400).json({ error: `Checklist wajib belum dicentang: ${missing.join(', ')}` });
  }
  let action: string;
  try {
    action = await withTx(async (c) => {
      // Admin HO / Super Admin boleh menetapkan cabang bengkel saat update status (dicatat di riwayat)
      if (isHO(u) && req.body?.branchId !== undefined) {
        const bf = await branchFields(req.body.branchId ? String(req.body.branchId) : null, c);
        if (req.body.branchId && !bf.branchId) throw Object.assign(new Error('Cabang Bengkel tidak ditemukan.'), { status: 400 });
        await changeBranch(unit, bf, u, 'update status', c);
      }
      // Servis pertama oleh bengkel = unit menjadi milik bengkel tersebut
      const owned = p.status && p.status !== 'BELUM SERVIS' ? await claimUnit(unit, u, c) : unit;
      Object.assign(unit, { branchId: owned.branchId, branchName: owned.branchName });
      const a = await applyStatus(owned, p, u, c);
      await recalcSPK(unit.spkId, c);
      return a;
    });
  } catch (e) {
    return httpErr(res, e);
  }
  if (u.role === 'MEKANIK' && (action === 'SERVICE_COMPLETED' || action === 'SERVICE_FAILED')) {
    await notify({
      type: 'MECHANIC_SERVICE_DONE',
      title: action === 'SERVICE_COMPLETED' ? 'Servis selesai' : 'Laporan kendala servis',
      message: `${u.displayName}: ${unit.stnkNoPolisi} (${unit.nomorSPK}) ${action === 'SERVICE_COMPLETED' ? 'SUDAH SERVIS' : 'GAGAL SERVIS - ' + p.alasanKendala}`,
      targetRoles: ['SUPER_ADMIN', 'ADMIN_HO', 'ADMIN', 'ADMIN_CABANG'],
      targetBranchId: unit.branchId,
      targetBranchName: unit.branchName,
      targetMenu: 'monitoring',
      data: { unitId: unit.id },
    });
  }
  await logActivity(u, action, 'units', unit.id, `${unit.stnkNoPolisi}: ${unit.status} → ${p.status}`);
  await bumpVersion();
  res.json({ ok: true, unit: mapRow(await getUnit(unit.id)) });
});

async function moveUnit(unit: any, target: any, reason: string, notes: string, user: User, c: Conn) {
  const t = now();
  await update('units', 'id', unit.id, {
    unitMekaar: target.unitMekaarName, unitMekaarId: target.id, cabangPNM: target.cabangPNM || unit.cabangPNM,
    picMekaar: target.picMekaar || unit.picMekaar, contactPerson: target.contactPerson || unit.contactPerson,
    updatedBy: user.uid, updatedByName: user.displayName, updatedAt: t,
  }, c);
  await insert('unit_movement_logs', {
    id: uuid(), unitId: unit.id, nomorSPK: unit.nomorSPK, stnkNoPolisi: unit.stnkNoPolisi, branchId: unit.branchId,
    oldUnitMekaar: unit.unitMekaar, newUnitMekaar: target.unitMekaarName, reason, notes: notes || null,
    changedBy: user.uid, changedByName: user.displayName, changedAt: t,
  }, c);
  await insert('service_logs', {
    id: uuid(), unitId: unit.id, nomorSPK: unit.nomorSPK, stnkNoPolisi: unit.stnkNoPolisi, namaType: unit.namaType,
    unitMekaar: target.unitMekaarName, area: unit.area, branchId: unit.branchId, branchName: unit.branchName,
    statusBefore: unit.status, statusAfter: unit.status, action: 'MOVE_UNIT',
    keterangan: `Pindah dari ${unit.unitMekaar || '-'} ke ${target.unitMekaarName}: ${reason}`,
    updatedBy: user.uid, updatedByName: user.displayName, timestamp: t,
  }, c);
}

r.post('/units/:id/move', async (req: AuthedRequest, res) => {
  const u = req.user!;
  const unit = await getUnit(String(req.params.id));
  if (!unit) return res.status(404).json({ error: 'Unit tidak ditemukan.' });
  if (!(await canAccessUnit(u, unit))) return res.status(403).json({ error: 'Unit bukan milik cabang Anda.' });
  const target = await one<any>('SELECT * FROM master_unit_mekaar WHERE id = ?', [req.body?.unitMekaarId]);
  if (!target) return res.status(400).json({ error: 'Pilih Unit Mekaar tujuan.' });
  if (!req.body?.reason) return res.status(400).json({ error: 'Alasan pemindahan wajib dipilih.' });
  await withTx((c) => moveUnit(unit, target, req.body.reason, req.body.notes, u, c));
  await logActivity(u, 'MOVE_UNIT', 'units', unit.id, `${unit.stnkNoPolisi}: ${unit.unitMekaar || '-'} → ${target.unitMekaarName}`);
  await bumpVersion();
  res.json({ ok: true });
});

r.post('/units/bulk-move', ADMINS, async (req: AuthedRequest, res) => {
  const u = req.user!;
  const ids: string[] = Array.isArray(req.body?.ids) ? req.body.ids : [];
  const target = await one<any>('SELECT * FROM master_unit_mekaar WHERE id = ?', [req.body?.unitMekaarId]);
  if (!target || !ids.length || !req.body?.reason) return res.status(400).json({ error: 'Pilih unit, Unit Mekaar tujuan, dan alasan.' });
  let moved = 0;
  await withTx(async (c) => {
    for (const id of ids) {
      const unit = await getUnit(id, c);
      if (!unit || !(await canAccessUnit(u, unit, c))) continue;
      await moveUnit(unit, target, req.body.reason, req.body.notes, u, c);
      moved++;
    }
  });
  await logActivity(u, 'BULK_MOVE_UNIT', 'units', null, `Memindahkan ${moved} unit ke ${target.unitMekaarName}`);
  await bumpVersion();
  res.json({ moved });
});

/** Pindahkan unit ke cabang lain + catat riwayat. Mengembalikan false bila cabang sudah sama. */
async function changeBranch(unit: any, bf: Awaited<ReturnType<typeof branchFields>>, u: User, note: string, c: Conn, t = now()) {
  if ((unit.branchId || null) === bf.branchId) return false;
  await update('units', 'id', unit.id, { ...bf, updatedBy: u.uid, updatedByName: u.displayName, updatedAt: t }, c);
  await insert('service_logs', {
    id: uuid(), unitId: unit.id, nomorSPK: unit.nomorSPK, stnkNoPolisi: unit.stnkNoPolisi, namaType: unit.namaType,
    unitMekaar: unit.unitMekaar, area: unit.area, branchId: bf.branchId || unit.branchId, branchName: bf.branchName || unit.branchName,
    statusBefore: unit.status, statusAfter: unit.status, action: 'CHANGE_BRANCH',
    keterangan: `Cabang bengkel: ${unit.branchName || 'belum dialokasi'} → ${bf.branchName || 'belum dialokasi / bebas diambil'}${note ? ` (${note})` : ''}`,
    updatedBy: u.uid, updatedByName: u.displayName, timestamp: t,
  }, c);
  Object.assign(unit, bf);
  return true;
}

/** Cari cabang bengkel dari nama/kode (abaikan spasi, tanda baca & huruf besar). */
async function findBranchByName(name: unknown, c?: Conn) {
  const k = nameKey(name);
  if (!k) return null;
  const all = await query<any>('SELECT id, branchName, branchCode FROM master_branches', [], c);
  return all.find((b) => nameKey(b.branchName) === k || nameKey(b.branchCode) === k) || null;
}

/**
 * Ubah Cabang Bengkel unit terpilih (Admin HO). branchId kosong = kembalikan ke "bebas diambil / belum dialokasi".
 * Riwayat: tiap unit dicatat di service_logs (CHANGE_BRANCH) dan audit trail.
 */
r.post('/units/bulk-branch', HO, async (req: AuthedRequest, res) => {
  const u = req.user!;
  const ids: string[] = Array.isArray(req.body?.ids) ? req.body.ids.map(String) : [];
  if (!ids.length) return res.status(400).json({ error: 'Pilih unit terlebih dahulu.' });
  const targetId = req.body?.branchId ? String(req.body.branchId) : null;
  const bf = await branchFields(targetId);
  if (targetId && !bf.branchId) return res.status(400).json({ error: 'Cabang Bengkel tujuan tidak ditemukan.' });
  const note = String(req.body?.notes || '').trim();
  const result = { updated: 0, unchanged: 0 };
  const spkIds = new Set<string>();
  const t = now();
  await withTx(async (c) => {
    for (const id of ids) {
      const unit = await getUnit(id, c);
      if (!unit) continue;
      if (!(await changeBranch(unit, bf, u, note, c, t))) { result.unchanged++; continue; }
      spkIds.add(unit.spkId);
      result.updated++;
    }
    for (const id of spkIds) await recalcSPK(id, c);
  });
  await logActivity(u, 'BULK_CHANGE_BRANCH', 'units', null,
    `Mengubah cabang bengkel ${result.updated} unit ke ${bf.branchName || 'belum dialokasi / bebas diambil'}${note ? ` (${note})` : ''}`);
  await bumpVersion();
  res.json(result);
});

/**
 * Bulk update status (form multi-select maupun Excel).
 * items: [{ id? , nomorSPK?, stnkNoPolisi?, noMesin?, status, tglSvc?, tanggalKunjungan?, alasanKendala?, keterangan? }]
 */
r.post('/units/bulk-status', ADMINS, async (req: AuthedRequest, res) => {
  const u = req.user!;
  const items: any[] = Array.isArray(req.body?.items) ? req.body.items : [];
  const result = { updated: 0, notFound: [] as string[], errors: [] as string[], failed: [] as { label: string; reason: string }[] };
  const fail = (label: string, reason: string) => { result.failed.push({ label, reason }); result.errors.push(`${label}: ${reason}`); };
  const spkIds = new Set<string>();
  await withTx(async (c) => {
    const byPlate = items.some((it) => !it.id && it.stnkNoPolisi) ? await plateIndex(c) : new Map<string, string[]>();
    for (const it of items) {
      let unit: any = null;
      if (it.id) unit = await getUnit(it.id, c);
      else if (it.stnkNoPolisi) {
        const plate = formatPlate(it.stnkNoPolisi);
        let rows = await unitsByPlate(byPlate, plate, it, c);
        if (rows.length > 1) {
          // Utamakan unit di SPK yang masih aktif
          const act = await query<any>(
            "SELECT id FROM spks WHERE id IN (?) AND isDeleted = 0 AND isClosed = 0 AND statusSPK <> 'NON AKTIF'", [rows.map((x) => x.spkId)], c);
          const ids = new Set(act.map((x) => x.id));
          const narrowed = rows.filter((x) => ids.has(x.spkId));
          if (narrowed.length) rows = narrowed;
        }
        unit = rows.length === 1 ? rows[0] : null;
        if (rows.length > 1) { fail(plate, `${rows.length} unit dengan nopol ini ada di SPK aktif — isi kolom NO SPK atau NO MESIN`); continue; }
      }
      const label = String(unit?.stnkNoPolisi || it.stnkNoPolisi || it.id);
      if (!unit) { result.notFound.push(label); fail(label, it.id ? 'Unit sudah dihapus' : 'Nopol tidak ditemukan di data kendaraan (cek penulisan / No. SPK)'); continue; }
      if (!(await canAccessUnit(u, unit, c))) {
        result.notFound.push(label);
        fail(label, unit.branchId ? `Unit milik ${unit.branchName || 'cabang lain'}, bukan cabang Anda` : 'SPK unit ini tidak ditugaskan ke cabang Anda');
        continue;
      }
      // Sama dengan update per unit: SPK CLOSED / NON AKTIF hanya boleh diubah Admin HO
      if (!isHO(u)) {
        const spk = await one<any>('SELECT nomorSPK, isClosed, statusSPK FROM spks WHERE id = ?', [unit.spkId], c);
        if (spk && (spk.isClosed || spk.statusSPK === 'NON AKTIF')) { fail(label, `SPK ${spk.nomorSPK} sudah ${spk.statusSPK} — hanya Admin HO yang bisa mengubah`); continue; }
      }
      // Kolom BENGKEL (khusus Admin HO): pindahkan cabang dulu, status boleh dikosongkan
      let branchChanged = false;
      if (isHO(u) && it.branchId !== undefined) {
        const bf = await branchFields(it.branchId || null, c);
        if (it.branchId && !bf.branchId) { fail(label, 'Cabang bengkel tujuan tidak ditemukan'); continue; }
        branchChanged = await changeBranch(unit, bf, u, 'update massal', c);
        if (branchChanged) spkIds.add(unit.spkId);
      }
      if (!it.status) { if (branchChanged) result.updated++; continue; }
      const status = String(it.status || '').toUpperCase().trim();
      const norm: UnitStatus | null =
        status.startsWith('SUDAH') ? 'SUDAH SERVIS' : status.startsWith('BELUM') ? 'BELUM SERVIS'
        : status.includes('TIDAK') || status.includes('GAGAL') || status.includes('KENDALA') ? 'TIDAK DAPAT DISERVIS' : null;
      if (!norm) { fail(label, `Status "${it.status}" tidak dikenal (pakai SUDAH / BELUM / GAGAL)`); continue; }
      try {
        if (norm !== 'BELUM SERVIS') unit = await claimUnit(unit, u, c);
        await applyStatus(unit, { ...it, status: norm, alasanKendala: it.alasanKendala || (norm === 'TIDAK DAPAT DISERVIS' ? 'Lainnya' : undefined) }, u, c);
        spkIds.add(unit.spkId);
        result.updated++;
      } catch (e: any) {
        fail(label, e.message);
      }
    }
    for (const id of spkIds) await recalcSPK(id, c);
  });
  await logActivity(u, 'BULK_UPDATE_STATUS', 'units', null, `Bulk update status ${result.updated} unit`);
  await bumpVersion();
  res.json(result);
});

/**
 * Update Massal: nopol yang tidak ada di SPK mana pun didaftarkan sebagai kendaraan baru (SPK Tambahan),
 * lalu masuk ke Verifikasi Motor Baru agar dilengkapi & diverifikasi Admin Cabang.
 * items: [{ __row?, stnkNoPolisi, noMesin?, nomorSPK?, unitMekaar?, branchId?, status?, tglSvc?, tanggalKunjungan?, alasanKendala?, keterangan?, mechanicName?, checklist? }]
 */
r.post('/units/bulk-new', ADMINS, async (req: AuthedRequest, res) => {
  const u = req.user!;
  const items: any[] = Array.isArray(req.body?.items) ? req.body.items.slice(0, 2000) : [];
  const result = { created: 0, failed: [] as { row?: number; label: string; reason: string }[] };
  const t = now();
  const spkIds = new Set<string>();
  const activePlates = new Map((await query<any>(
    'SELECT u.stnkNoPolisi, u.nomorSPK FROM units u JOIN spks s ON s.id = u.spkId WHERE u.isDeleted = 0 AND s.isDeleted = 0',
  )).map((x) => [plateSqlKey(x.stnkNoPolisi), x.nomorSPK as string]));
  let masters = new MasterCache();
  const created: { plate: string; branchId: string | null; branchName: string | null; nomorSPK: string }[] = [];
  for (const it of items) {
    const plate = formatPlate(it.stnkNoPolisi);
    const label = plate || String(it.stnkNoPolisi || '-');
    const fail = (reason: string) => result.failed.push({ row: it.__row, label, reason });
    if (!plate || plate.replace(/\s/g, '').length < 3) { fail('No. Polisi kosong / tidak valid'); continue; }
    try {
      await withTx(async (c) => {
        // Cek ulang ke database (memakai indeks) untuk nopol yang baru didaftarkan pengguna lain saat proses berjalan
        const known = activePlates.get(plateSqlKey(plate));
        const dup = known ? { nomorSPK: known } : await one<any>(
          `SELECT u.nomorSPK FROM units u JOIN spks s ON s.id = u.spkId
            WHERE u.isDeleted = 0 AND s.isDeleted = 0 AND u.stnkNoPolisi = ? LIMIT 1`, [plate], c);
        if (dup) throw Object.assign(new Error(`Sudah terdaftar di SPK ${dup.nomorSPK}`), { status: 409 });
        const um = it.unitMekaar ? await ensureUnitMekaar(it.unitMekaar, {}, c, masters) : null;
        // Cabang: Admin Cabang = cabangnya sendiri; Admin HO = kolom BENGKEL di file (bila ada)
        let branchId: string | null = isHO(u) ? (it.branchId || null) : u.branchId || null;
        let spk: any = null;
        if (it.nomorSPK) {
          spk = await one<any>("SELECT * FROM spks WHERE nomorSPK = ? AND isDeleted = 0 AND isClosed = 0 AND statusSPK <> 'NON AKTIF'", [String(it.nomorSPK).trim()], c);
          if (!spk) throw Object.assign(new Error(`SPK ${it.nomorSPK} tidak ada / tidak aktif`), { status: 400 });
        } else spk = await pickSpk(branchId, um?.id ?? null);
        if (!spk) throw Object.assign(new Error('Belum ada SPK aktif untuk menampung unit ini'), { status: 400 });
        if (!branchId) {
          // SPK dengan satu bengkel ditugaskan → langsung ke bengkel itu agar Admin Cabang bisa melengkapi
          const pool = await query<any>('SELECT branchId FROM spk_branches WHERE spkId = ?', [spk.id], c);
          if (pool.length === 1) branchId = pool[0].branchId;
        }
        const bf = await branchFields(branchId, c);
        const noMesin = String(it.noMesin || '').toUpperCase().replace(/\s/g, '');
        const missing = [!noMesin && 'No. Mesin', !um && 'Unit Mekaar'].filter(Boolean).join(', ');
        const unitId = uuid();
        const cnt = await one<any>('SELECT COUNT(*) n FROM units WHERE spkId = ?', [spk.id], c);
        const unit: any = {
          id: unitId, spkId: spk.id, nomorSPK: spk.nomorSPK, no: Number(cnt?.n || 0) + 1, stnkNoPolisi: plate, noMesin, noRangka: '',
          ...bf, region: um?.region || null, area: um?.area || null,
          unitMekaar: um?.unitMekaarName ?? null, unitMekaarId: um?.id ?? null, cabangPNM: um?.cabangPNM || null,
          picMekaar: um?.picMekaar || null, contactPerson: um?.contactPerson || null, status: 'BELUM SERVIS', isAdditional: true,
          keterangan: 'SPK Tambahan (dari Update Massal)', updatedBy: u.uid, updatedByName: u.displayName, createdAt: t, updatedAt: t,
        };
        await insert('units', unit, c);
        await insert('unit_requests', {
          id: uuid(), unitId, spkId: spk.id, nomorSPK: spk.nomorSPK, stnkNoPolisi: plate, noMesin, unitMekaarId: um?.id ?? null,
          unitMekaar: um?.unitMekaarName ?? null, cabangPNM: um?.cabangPNM || null, reason: 'SPK Tambahan (Update Massal)',
          notes: missing ? `Perlu dilengkapi Admin Cabang: ${missing}` : null,
          branchId: bf.branchId, branchName: bf.branchName, requestStatus: 'PENDING',
          requestedBy: u.uid, requestedByName: u.displayName, createdAt: t, updatedAt: t,
        }, c);
        const st = String(it.status || '').toUpperCase();
        if (st && st !== 'BELUM SERVIS') {
          await applyStatus(unit, { ...it, status: st as UnitStatus, alasanKendala: it.alasanKendala || (st === 'TIDAK DAPAT DISERVIS' ? 'Lainnya' : undefined) }, u, c);
        }
        spkIds.add(spk.id);
        created.push({ plate, branchId: bf.branchId, branchName: bf.branchName, nomorSPK: spk.nomorSPK });
      });
      result.created++;
      activePlates.set(plateSqlKey(plate), created[created.length - 1].nomorSPK);
    } catch (e: any) {
      masters = new MasterCache(); // transaksi dibatalkan: master yang baru dibuat ikut batal
      if (e?.code === 'ER_DUP_ENTRY') fail('Sudah ada di SPK tujuan');
      else if (e?.status) fail(e.message);
      else throw e;
    }
  }
  for (const id of spkIds) await recalcSPK(id);
  if (created.length) {
    await logActivity(u, 'BULK_NEW_UNIT', 'units', null, `Update Massal: ${created.length} kendaraan baru (SPK Tambahan) didaftarkan`);
    // Satu notifikasi per cabang agar Admin Cabang melengkapi & memverifikasi
    const byBranch = new Map<string, typeof created>();
    created.forEach((x) => byBranch.set(x.branchId || '', [...(byBranch.get(x.branchId || '') || []), x]));
    for (const [bid, list] of byBranch) {
      await notify({
        type: 'VEHICLE_DATA_CHANGED',
        title: 'Kendaraan baru (SPK Tambahan) perlu diverifikasi',
        message: `${list.length} kendaraan dari Update Massal oleh ${u.displayName}: ${list.slice(0, 5).map((x) => x.plate).join(', ')}${list.length > 5 ? ', …' : ''}. Lengkapi data & verifikasi.`,
        targetRoles: ['SUPER_ADMIN', 'ADMIN_HO', 'ADMIN', 'ADMIN_CABANG'],
        targetBranchId: bid || null, targetBranchName: list[0].branchName, targetMenu: 'requests',
      });
    }
  }
  await bumpVersion();
  res.json(result);
});

/** Update massal data kendaraan (melengkapi data belum lengkap). Cocokkan by id atau nopol+SPK. */
r.post('/units/bulk-update-data', HO, async (req: AuthedRequest, res) => {
  const u = req.user!;
  const items: any[] = Array.isArray(req.body?.items) ? req.body.items : [];
  const result = { updated: 0, unchanged: 0, notFound: [] as string[], failed: [] as { row?: number; label: string; reason: string }[] };
  await withTx(async (c) => {
    const byPlate = items.some((it) => !it.id && it.stnkNoPolisi) ? await plateIndex(c) : new Map<string, string[]>();
    const masters = new MasterCache();
    const spkIds = new Set<string>();
    for (const it of items) {
      let unit: any = null;
      if (it.id) unit = await getUnit(it.id, c);
      else if (it.stnkNoPolisi) {
        const rows = await unitsByPlate(byPlate, formatPlate(it.stnkNoPolisi), { nomorSPK: it.nomorSPK }, c);
        unit = rows.length === 1 ? rows[0] : null;
        if (rows.length > 1) {
          result.notFound.push(String(it.stnkNoPolisi));
          result.failed.push({ row: it.__row, label: String(it.stnkNoPolisi), reason: `${rows.length} unit dengan nopol ini (beda SPK) — isi kolom NO SPK` });
          continue;
        }
      }
      if (!unit) {
        result.notFound.push(String(it.stnkNoPolisi || it.id));
        result.failed.push({ row: it.__row, label: String(it.stnkNoPolisi || it.id), reason: it.nomorSPK ? `Nopol tidak ditemukan di SPK ${it.nomorSPK}` : 'Nopol tidak ditemukan di data kendaraan' });
        continue;
      }
      const d: any = {};
      for (const f of ['noRangka', 'noMesin', 'namaType', 'tahunPembuatan', 'cabangPNM', 'picMekaar', 'contactPerson', 'alamat']) {
        if (it[f] !== undefined && String(it[f]).trim() !== '') d[f] = ['noRangka', 'noMesin'].includes(f) ? String(it[f]).toUpperCase().trim() : String(it[f]).trim();
      }
      if (d.cabangPNM) d.cabangPNM = await ensureCabangPNM(d.cabangPNM, u.displayName, c, masters);
      if (it.unitMekaar) {
        const um = await ensureUnitMekaar(it.unitMekaar, { ...it, cabangPNM: d.cabangPNM }, c, masters);
        if (um) Object.assign(d, { unitMekaar: um.unitMekaarName, unitMekaarId: um.id });
      }
      let branchChanged = false;
      if (it.branchName !== undefined && String(it.branchName).trim() !== '') {
        const b = await findBranchByName(it.branchName, c);
        if (!b) {
          result.notFound.push(`${unit.stnkNoPolisi} (bengkel "${it.branchName}" tidak dikenal)`);
          result.failed.push({ row: it.__row, label: unit.stnkNoPolisi, reason: `Bengkel "${it.branchName}" tidak ada di master Cabang Bengkel` });
          continue;
        }
        branchChanged = await changeBranch(unit, await branchFields(b.id, c), u, 'update data via Excel', c);
        if (branchChanged) spkIds.add(unit.spkId);
      }
      if (!Object.keys(d).length) { if (branchChanged) result.updated++; else result.unchanged++; continue; }
      await update('units', 'id', unit.id, { ...d, updatedBy: u.uid, updatedByName: u.displayName, updatedAt: now() }, c);
      result.updated++;
    }
    for (const id of spkIds) await recalcSPK(id, c);
  });
  await logActivity(u, 'BULK_UPDATE_DATA', 'units', null, `Melengkapi data ${result.updated} unit`);
  await bumpVersion();
  res.json(result);
});

// ---------- IMPOR EXCEL ----------
r.post('/import', HO, async (req: AuthedRequest, res) => {
  const u = req.user!;
  const spkIn = req.body?.spk || {};
  const rows: any[] = Array.isArray(req.body?.rows) ? req.body.rows : [];
  const strategy: 'UPDATE' | 'SKIP' = req.body?.duplicateStrategy === 'SKIP' ? 'SKIP' : 'UPDATE';
  const nomorSPK = String(spkIn.nomorSPK || '').trim();
  if (!nomorSPK) return res.status(400).json({ error: 'Nomor SPK wajib diisi.' });
  if (!rows.length) return res.status(400).json({ error: 'Tidak ada baris untuk diimpor.' });

  const summary = { nomorSPK, problems: [] as { row?: number; label: string; reason: string }[], spkCreated: false, mappedPrevious: 0, inserted: 0, updated: 0, skipped: 0, duplicatesInFile: 0, invalid: 0 };
  const t = now();

  const spkId = await withTx(async (c) => {
    let spk = await one<any>('SELECT * FROM spks WHERE nomorSPK = ?', [nomorSPK], c);
    const tglSPK = normalizeDate(spkIn.tanggalSPK) || null;
    const bulan = bulanOf(spkIn.masaBerlakuBulan);
    const header = {
      tanggalSPK: tglSPK,
      // Tanggal kedaluwarsa = tanggal SPK + masa berlaku (bulan)
      masaBerlaku: (bulan && tglSPK ? addMonthsYMD(tglSPK, bulan) : normalizeDate(spkIn.masaBerlaku)) || null,
      tanggalKunjungan: normalizeDate(spkIn.tanggalKunjungan) || null,
      picBengkel: spkIn.picBengkel || null,
    };
    if (!spk) {
      const id = uuid();
      await insert('spks', { id, nomorSPK, ...header, assignedBranches: [], createdAt: t, updatedAt: t }, c);
      spk = { id, nomorSPK };
      summary.spkCreated = true;
    } else {
      const patch: any = { updatedAt: t };
      // SPK lama: tanggal hanya diisi bila masih kosong (perpanjangan lewat tombol Perpanjang)
      for (const [k, v] of Object.entries(header)) if (v && (!spk[k] || spk.isDeleted)) patch[k] = v;
      if (spk.isDeleted) Object.assign(patch, { isDeleted: false, deletedAt: null, deletedBy: null, isClosed: false, statusSPK: 'BELUM DIMULAI' });
      await update('spks', 'id', spk.id, patch, c);
    }

    // Bengkel yang ditugaskan: unit tanpa cabang bebas diambil bengkel-bengkel ini
    await setSpkBranches(spk.id, spkIn.branchIds, false, c);
    const existing = await query<any>('SELECT * FROM units WHERE nomorSPK = ?', [nomorSPK], c);
    const byKey = new Map(existing.map((e) => [`${e.stnkNoPolisi.replace(/\s/g, '')}___${e.noMesin}`, e]));
    const seen = new Set<string>();
    const branchCache = new Map<string, any>();
    let no = existing.length;
    const previousBranch = await previousBranchFinder(spk.id, c);
    const masters = new MasterCache();

    for (const raw of rows) {
      const plate = formatPlate(raw.stnkNoPolisi);
      if (!plate) { summary.invalid++; summary.problems.push({ row: raw.__row, label: String(raw.noMesin || '-'), reason: 'No. Polisi kosong / tidak valid' }); continue; }
      const noMesin = String(raw.noMesin ?? '').toUpperCase().trim();
      const key = `${plate.replace(/\s/g, '')}___${noMesin}`;
      // Aturan anti-duplikasi: Nopol sama + Mesin sama -> hanya baris pertama
      if (seen.has(key)) { summary.duplicatesInFile++; summary.problems.push({ row: raw.__row, label: plate, reason: 'Duplikat di file (No. Polisi & No. Mesin sama)' }); continue; }
      seen.add(key);

      // Kendaraan yang pernah diservis otomatis ke bengkel sebelumnya
      if (!raw.branchId) {
        const prev = previousBranch(plate, noMesin);
        if (prev) { raw.branchId = prev; summary.mappedPrevious++; }
      }
      if (raw.branchId && !branchCache.has(raw.branchId)) branchCache.set(raw.branchId, await branchFields(raw.branchId, c));
      const bf = raw.branchId ? branchCache.get(raw.branchId) : await branchFields(null);
      // Nama dicocokkan longgar (abaikan spasi/tanda baca) agar tidak terbentuk master dobel
      const pnm = await ensureCabangPNM(raw.cabangPNM, u.displayName, c, masters);
      const um = await ensureUnitMekaar(raw.unitMekaar, { ...raw, cabangPNM: pnm }, c, masters);

      const data: any = {
        spkId: spk.id, nomorSPK, stnkNoPolisi: plate, noMesin,
        noRangka: String(raw.noRangka ?? '').toUpperCase().trim(),
        namaType: raw.namaType || null, tahunPembuatan: raw.tahunPembuatan ? String(raw.tahunPembuatan).slice(0, 10) : null,
        ...bf, picBengkel: raw.picBengkel || null, noTelp: raw.noTelp ? String(raw.noTelp) : null,
        region: String(raw.region ?? '').trim() || um?.region || null, area: String(raw.area ?? '').trim() || um?.area || null,
        unitMekaar: um?.unitMekaarName ?? null, unitMekaarId: um?.id ?? null, cabangPNM: pnm || um?.cabangPNM || null,
        picMekaar: raw.picMekaar || null, contactPerson: raw.contactPerson ? String(raw.contactPerson) : null,
        tglLastService: normalizeDate(raw.tglLastService) || null, alamat: raw.alamat || null,
        isOutsideSpk: !!raw.isOutsideSpk, isAdditional: !!raw.isAdditional,
        importedAt: t, updatedAt: t, updatedBy: u.uid, updatedByName: u.displayName,
      };
      const ex = byKey.get(key);
      if (ex) {
        if (strategy === 'SKIP' && !ex.isDeleted) { summary.skipped++; summary.problems.push({ row: raw.__row, label: plate, reason: `Sudah ada di SPK ${nomorSPK} — dilewati sesuai pilihan "Lewati"` }); continue; }
        if (ex.isDeleted) Object.assign(data, { isDeleted: false, status: 'BELUM SERVIS', tglSvc: '', tanggalKunjungan: '' });
        // Unit yang sudah punya bengkel (mis. sudah diambil) tidak dikosongkan lagi oleh impor ulang
        else if (!raw.branchId && ex.branchId) for (const k of ['branchId', 'branchName', 'bengkel', 'assignmentStatus']) delete data[k];
        await update('units', 'id', ex.id, data, c);
        summary.updated++;
      } else {
        await insert('units', { id: uuid(), no: ++no, ...data, status: 'BELUM SERVIS', createdAt: t }, c);
        summary.inserted++;
      }
    }
    await exec('UPDATE spks SET totalUnit = -1 WHERE id = ?', [spk.id], c);
    await recalcSPK(spk.id, c);
    // SPK utama memakai cabang pertama jika belum ada
    const first = await one<any>('SELECT branchId, branchName FROM units WHERE spkId = ? AND branchId IS NOT NULL AND isDeleted = 0 LIMIT 1', [spk.id], c);
    if (first) await exec('UPDATE spks SET branchId = COALESCE(branchId, ?), branchName = COALESCE(branchName, ?), bengkel = COALESCE(bengkel, ?) WHERE id = ?', [first.branchId, first.branchName, first.branchName, spk.id], c);
    return spk.id as string;
  });

  await logActivity(u, 'IMPORT_SPK', 'spks', spkId, `Impor SPK ${nomorSPK}: ${summary.inserted} baru, ${summary.updated} diperbarui, ${summary.skipped} dilewati`);
  await notify({
    type: 'SPK_IMPORTED',
    title: `SPK ${nomorSPK} diimpor`,
    message: `${summary.inserted} unit baru, ${summary.updated} diperbarui.`,
    targetRoles: ['SUPER_ADMIN', 'ADMIN_HO', 'ADMIN', 'ADMIN_CABANG', 'MEKANIK'],
    targetMenu: 'spk',
  });
  await bumpVersion();
  res.json({ ...summary, spkId });
});

export default r;
