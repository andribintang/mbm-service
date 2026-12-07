/**
 * v1.1 — Master checklist servis & pendaftaran motor baru oleh mekanik.
 * Router ini dipasang di dalam router operations (sudah ter-autentikasi).
 */
import { Router } from 'express';
import { query, one, insert, update, exec, mapRow, uuid, now, bumpVersion, withTx } from '../db';
import { requireRoles, isHO, canAccessBranch, type AuthedRequest } from '../auth';
import { logActivity, notify, recalcSPK, formatPlate } from '../services';
import { ensureUnitMekaar } from '../masterMatch';

const r = Router();
const HO = requireRoles('SUPER_ADMIN', 'ADMIN_HO');
const ADMINS = requireRoles('SUPER_ADMIN', 'ADMIN_HO', 'ADMIN_CABANG');

export const mapChecklist = (row: any) => ({ ...row, isRequired: !!row.isRequired, isActive: !!row.isActive, sortOrder: Number(row.sortOrder) });

// ---------- MASTER CHECKLIST SERVIS ----------
r.post('/checklist', HO, async (req: AuthedRequest, res) => {
  const itemName = String(req.body?.itemName || '').trim();
  if (!itemName) return res.status(400).json({ error: 'Nama item checklist wajib diisi.' });
  const max = await one<any>('SELECT COALESCE(MAX(sortOrder), 0) m FROM master_checklist');
  const t = now();
  const row = {
    id: uuid(), itemName, description: String(req.body?.description || '').trim() || null,
    sortOrder: Number(max?.m || 0) + 1, isRequired: !!req.body?.isRequired, isActive: true, createdAt: t, updatedAt: t,
  };
  try {
    await insert('master_checklist', row);
  } catch (e: any) {
    if (e?.code === 'ER_DUP_ENTRY') return res.status(409).json({ error: `Item "${itemName}" sudah ada.` });
    throw e;
  }
  await logActivity(req.user!, 'CREATE', 'master_checklist', row.id, `Menambah item checklist: ${itemName}`);
  await bumpVersion();
  res.json(row);
});

r.put('/checklist/:id', HO, async (req: AuthedRequest, res) => {
  const id = String(req.params.id);
  const before = await one<any>('SELECT * FROM master_checklist WHERE id = ?', [id]);
  if (!before) return res.status(404).json({ error: 'Item checklist tidak ditemukan.' });
  const d: any = {};
  if (req.body?.itemName !== undefined) {
    d.itemName = String(req.body.itemName).trim();
    if (!d.itemName) return res.status(400).json({ error: 'Nama item checklist wajib diisi.' });
  }
  if (req.body?.description !== undefined) d.description = String(req.body.description || '').trim() || null;
  if (req.body?.isRequired !== undefined) d.isRequired = !!req.body.isRequired;
  if (req.body?.isActive !== undefined) d.isActive = !!req.body.isActive;
  try {
    await update('master_checklist', 'id', id, { ...d, updatedAt: now() });
  } catch (e: any) {
    if (e?.code === 'ER_DUP_ENTRY') return res.status(409).json({ error: `Item "${d.itemName}" sudah ada.` });
    throw e;
  }
  await logActivity(req.user!, 'UPDATE', 'master_checklist', id, `Mengubah item checklist: ${d.itemName || before.itemName}`, before, d);
  await bumpVersion();
  res.json({ ok: true });
});

r.post('/checklist/reorder', HO, async (req: AuthedRequest, res) => {
  const ids: string[] = Array.isArray(req.body?.ids) ? req.body.ids : [];
  await withTx(async (c) => {
    for (let i = 0; i < ids.length; i++) await exec('UPDATE master_checklist SET sortOrder = ? WHERE id = ?', [i + 1, ids[i]], c);
  });
  await bumpVersion();
  res.json({ ok: true });
});

r.delete('/checklist/:id', HO, async (req: AuthedRequest, res) => {
  const id = String(req.params.id);
  const before = await one<any>('SELECT * FROM master_checklist WHERE id = ?', [id]);
  if (!before) return res.status(404).json({ error: 'Item checklist tidak ditemukan.' });
  await exec('DELETE FROM master_checklist WHERE id = ?', [id]);
  await logActivity(req.user!, 'DELETE', 'master_checklist', id, `Menghapus item checklist: ${before.itemName}`, before, null);
  await bumpVersion();
  res.json({ ok: true });
});

// ---------- PENDAFTARAN MOTOR BARU (oleh mekanik) ----------
export const ADD_UNIT_REASONS = [
  'Unit tidak ada di daftar SPK',
  'Unit pengganti / mutasi dari kantor lain',
  'Unit baru milik kantor Mekaar',
  'Data nopol di SPK salah / berubah',
  'Lainnya',
];

const MAX_PHOTO = 2_500_000; // ~1.8MB biner; foto sudah dikompres di perangkat

/** Pilih SPK aktif yang paling cocok untuk unit tambahan. */
export async function pickSpk(branchId: string | null, unitMekaarId: string | null) {
  const active = "s.isDeleted = 0 AND s.isClosed = 0 AND s.statusSPK <> 'NON AKTIF'";
  if (branchId && unitMekaarId) {
    const s = await one<any>(
      `SELECT s.* FROM spks s JOIN units u ON u.spkId = s.id
        WHERE ${active} AND u.isDeleted = 0 AND u.branchId = ? AND u.unitMekaarId = ?
        ORDER BY s.createdAt DESC LIMIT 1`, [branchId, unitMekaarId]);
    if (s) return s;
  }
  if (branchId) {
    const s = await one<any>(
      `SELECT s.* FROM spks s WHERE ${active} AND (s.branchId = ? OR s.id IN (SELECT DISTINCT spkId FROM units WHERE branchId = ? AND isDeleted = 0))
        ORDER BY s.createdAt DESC LIMIT 1`, [branchId, branchId]);
    if (s) return s;
  }
  return one<any>(`SELECT s.* FROM spks s WHERE ${active} ORDER BY s.createdAt DESC LIMIT 1`);
}

r.post('/unit-requests', async (req: AuthedRequest, res) => {
  const u = req.user!;
  const b = req.body || {};
  const plate = formatPlate(b.stnkNoPolisi);
  const noMesin = String(b.noMesin || '').toUpperCase().replace(/\s/g, '');
  const reason = String(b.reason || '').trim();
  if (!plate || plate.replace(/\s/g, '').length < 3) return res.status(400).json({ error: 'No. Polisi wajib diisi.' });
  if (!noMesin) return res.status(400).json({ error: 'No. Mesin wajib diisi.' });
  if (!reason) return res.status(400).json({ error: 'Alasan penambahan unit wajib dipilih.' });
  const um = await one<any>('SELECT * FROM master_unit_mekaar WHERE id = ?', [b.unitMekaarId]);
  if (!um) return res.status(400).json({ error: 'Pilih kantor Unit Mekaar.' });
  for (const k of ['photoMotor', 'photoBeritaAcara']) {
    if (b[k] && (typeof b[k] !== 'string' || !b[k].startsWith('data:image/') || b[k].length > MAX_PHOTO)) {
      return res.status(400).json({ error: 'Foto tidak valid atau terlalu besar.' });
    }
  }

  // Cegah dobel: nopol sudah ada di SPK aktif / sudah diajukan
  const dup = await one<any>(
    `SELECT u.nomorSPK, u.branchName FROM units u JOIN spks s ON s.id = u.spkId
      WHERE u.isDeleted = 0 AND s.isDeleted = 0 AND REPLACE(u.stnkNoPolisi, ' ', '') = ? LIMIT 1`,
    [plate.replace(/\s/g, '')],
  );
  if (dup) {
    return res.status(409).json({
      error: `No. Polisi ${plate} sudah terdaftar di SPK ${dup.nomorSPK}${dup.branchName ? ' (cabang ' + dup.branchName + ')' : ' (belum dialokasi ke cabang)'}. Hubungi Admin bila perlu dipindahkan.`,
    });
  }

  const branchId = isHO(u) ? (b.branchId || u.branchId || null) : u.branchId || null;
  const spk = b.spkId
    ? await one<any>("SELECT * FROM spks WHERE id = ? AND isDeleted = 0 AND isClosed = 0 AND statusSPK <> 'NON AKTIF'", [b.spkId])
    : await pickSpk(branchId, um.id);
  if (!spk) return res.status(400).json({ error: 'Belum ada SPK aktif untuk menampung unit ini. Hubungi Admin HO.' });

  const branch = branchId ? await one<any>('SELECT * FROM master_branches WHERE id = ?', [branchId]) : null;
  const t = now();
  const unitId = uuid();
  const reqId = uuid();
  const notes = String(b.notes || '').trim();
  try {
    await withTx(async (c) => {
      const cnt = await one<any>('SELECT COUNT(*) n FROM units WHERE spkId = ?', [spk.id], c);
      await insert('units', {
        id: unitId, spkId: spk.id, nomorSPK: spk.nomorSPK, no: Number(cnt?.n || 0) + 1, stnkNoPolisi: plate, noMesin, noRangka: '',
        branchId: branch?.id ?? null, branchName: branch?.branchName ?? null, bengkel: branch?.branchName ?? null,
        assignmentStatus: branch ? 'ASSIGNED' : 'UNASSIGNED', region: um.region || branch?.region || null, area: um.area || branch?.area || null,
        unitMekaar: um.unitMekaarName, unitMekaarId: um.id, cabangPNM: um.cabangPNM || null, picMekaar: um.picMekaar || null,
        contactPerson: um.contactPerson || null, status: 'BELUM SERVIS', isAdditional: true,
        keterangan: `Motor tambahan (${reason})${notes ? ': ' + notes : ''}`,
        updatedBy: u.uid, updatedByName: u.displayName, createdAt: t, updatedAt: t,
      }, c);
      await insert('unit_requests', {
        id: reqId, unitId, spkId: spk.id, nomorSPK: spk.nomorSPK, stnkNoPolisi: plate, noMesin, unitMekaarId: um.id,
        unitMekaar: um.unitMekaarName, cabangPNM: um.cabangPNM || null, reason, notes: notes || null,
        photoMotor: b.photoMotor || null, photoBeritaAcara: b.photoBeritaAcara || null,
        branchId: branch?.id ?? null, branchName: branch?.branchName ?? null, requestStatus: 'PENDING',
        requestedBy: u.uid, requestedByName: u.displayName, createdAt: t, updatedAt: t,
      }, c);
      await recalcSPK(spk.id, c);
    });
  } catch (e: any) {
    if (e?.code === 'ER_DUP_ENTRY') return res.status(409).json({ error: 'Unit dengan No. Polisi & No. Mesin ini sudah ada di SPK.' });
    throw e;
  }
  await logActivity(u, 'REGISTER_NEW_UNIT', 'units', unitId, `Mendaftarkan motor baru ${plate} (${um.unitMekaarName}) ke SPK ${spk.nomorSPK}: ${reason}`);
  await notify({
    type: 'VEHICLE_DATA_CHANGED',
    title: 'Motor baru didaftarkan mekanik',
    message: `${u.displayName} mendaftarkan ${plate} (${um.unitMekaarName}) ke SPK ${spk.nomorSPK}. Alasan: ${reason}. Mohon diverifikasi.`,
    targetRoles: ['SUPER_ADMIN', 'ADMIN_HO', 'ADMIN', 'ADMIN_CABANG'],
    targetBranchId: branch?.id ?? null,
    targetBranchName: branch?.branchName ?? null,
    targetMenu: 'requests',
    data: { unitId, requestId: reqId },
  });
  await bumpVersion();
  res.json({ ok: true, unitId, requestId: reqId, nomorSPK: spk.nomorSPK });
});

r.get('/unit-requests/:id/photos', async (req: AuthedRequest, res) => {
  const row = await one<any>('SELECT branchId, photoMotor, photoBeritaAcara FROM unit_requests WHERE id = ?', [String(req.params.id)]);
  if (!row) return res.status(404).json({ error: 'Data tidak ditemukan.' });
  if (!canAccessBranch(req.user!, row.branchId)) return res.status(403).json({ error: 'Bukan data cabang Anda.' });
  res.setHeader('Cache-Control', 'private, max-age=3600');
  res.json({ photoMotor: row.photoMotor, photoBeritaAcara: row.photoBeritaAcara });
});

/** Admin Cabang / HO melengkapi data kendaraan baru (mis. dari Update Massal) sebelum diverifikasi. */
r.post('/unit-requests/:id/complete', ADMINS, async (req: AuthedRequest, res) => {
  const u = req.user!;
  const id = String(req.params.id);
  const rq = await one<any>('SELECT * FROM unit_requests WHERE id = ?', [id]);
  if (!rq) return res.status(404).json({ error: 'Data tidak ditemukan.' });
  if (!canAccessBranch(u, rq.branchId)) return res.status(403).json({ error: 'Bukan data cabang Anda.' });
  const b = req.body || {};
  const noMesin = String(b.noMesin ?? rq.noMesin ?? '').toUpperCase().replace(/\s/g, '');
  if (!noMesin) return res.status(400).json({ error: 'No. Mesin wajib diisi.' });
  for (const k of ['photoMotor', 'photoBeritaAcara']) {
    if (b[k] && (typeof b[k] !== 'string' || !b[k].startsWith('data:image/') || b[k].length > MAX_PHOTO)) {
      return res.status(400).json({ error: 'Foto tidak valid atau terlalu besar.' });
    }
  }
  const t = now();
  try {
    await withTx(async (c) => {
      const um = b.unitMekaarId ? await one<any>('SELECT * FROM master_unit_mekaar WHERE id = ?', [b.unitMekaarId], c)
        : b.unitMekaar ? await ensureUnitMekaar(b.unitMekaar, {}, c)
        : rq.unitMekaarId ? await one<any>('SELECT * FROM master_unit_mekaar WHERE id = ?', [rq.unitMekaarId], c) : null;
      if (!um) throw Object.assign(new Error('Pilih Unit Mekaar.'), { status: 400 });
      // Admin HO boleh menentukan bengkel; Admin Cabang mengambil alih ke cabangnya bila belum ada
      let branch: any = null;
      const bid = isHO(u) ? (b.branchId !== undefined ? b.branchId : rq.branchId) : (rq.branchId || u.branchId);
      if (bid) branch = await one<any>('SELECT * FROM master_branches WHERE id = ?', [bid], c);
      const reqPatch: any = {
        noMesin, unitMekaarId: um.id, unitMekaar: um.unitMekaarName, cabangPNM: um.cabangPNM || null,
        branchId: branch?.id ?? null, branchName: branch?.branchName ?? null, updatedAt: t,
      };
      if (b.notes !== undefined) reqPatch.notes = String(b.notes || '').trim() || null;
      if (b.photoMotor) reqPatch.photoMotor = b.photoMotor;
      if (b.photoBeritaAcara) reqPatch.photoBeritaAcara = b.photoBeritaAcara;
      await update('unit_requests', 'id', id, reqPatch, c);
      if (rq.unitId) {
        const unitPatch: any = {
          noMesin, unitMekaarId: um.id, unitMekaar: um.unitMekaarName, cabangPNM: um.cabangPNM || null,
          picMekaar: um.picMekaar || null, contactPerson: um.contactPerson || null, region: um.region || null, area: um.area || null,
          updatedBy: u.uid, updatedByName: u.displayName, updatedAt: t,
        };
        for (const k of ['noRangka', 'namaType', 'tahunPembuatan']) if (b[k] !== undefined) unitPatch[k] = String(b[k] || '').toUpperCase().trim() || null;
        if (branch || isHO(u)) Object.assign(unitPatch, {
          branchId: branch?.id ?? null, branchName: branch?.branchName ?? null, bengkel: branch?.branchName ?? null,
          assignmentStatus: branch ? 'ASSIGNED' : 'UNASSIGNED',
        });
        await update('units', 'id', rq.unitId, unitPatch, c);
        if (rq.spkId) await recalcSPK(rq.spkId, c);
      }
    });
  } catch (e: any) {
    if (e?.code === 'ER_DUP_ENTRY') return res.status(409).json({ error: 'Kombinasi No. Polisi & No. Mesin sudah ada di SPK ini.' });
    if (e?.status) return res.status(e.status).json({ error: e.message });
    throw e;
  }
  await logActivity(u, 'COMPLETE_NEW_UNIT', 'unit_requests', id, `Melengkapi data motor baru ${rq.stnkNoPolisi}`);
  await bumpVersion();
  res.json({ ok: true });
});

r.post('/unit-requests/:id/review', ADMINS, async (req: AuthedRequest, res) => {
  const u = req.user!;
  const id = String(req.params.id);
  const rq = await one<any>('SELECT id, unitId, spkId, stnkNoPolisi, noMesin, unitMekaarId, branchId, requestStatus FROM unit_requests WHERE id = ?', [id]);
  if (!rq) return res.status(404).json({ error: 'Data tidak ditemukan.' });
  if (!canAccessBranch(u, rq.branchId)) return res.status(403).json({ error: 'Bukan data cabang Anda.' });
  const action = String(req.body?.action || '');
  if (action === 'APPROVE' && (!rq.noMesin || !rq.unitMekaarId)) {
    return res.status(400).json({ error: 'Lengkapi No. Mesin & Unit Mekaar terlebih dahulu (tombol Lengkapi Data).' });
  }
  const notes = String(req.body?.notes || '').trim() || null;
  if (!['APPROVE', 'REJECT'].includes(action)) return res.status(400).json({ error: 'Aksi tidak dikenal.' });
  if (action === 'REJECT' && !notes) return res.status(400).json({ error: 'Isi alasan penolakan.' });
  const t = now();
  await withTx(async (c) => {
    await update('unit_requests', 'id', id, {
      requestStatus: action === 'APPROVE' ? 'APPROVED' : 'REJECTED', reviewedByName: u.displayName, reviewedAt: t, reviewNotes: notes, updatedAt: t,
    }, c);
    if (rq.unitId) {
      if (action === 'REJECT') await exec('UPDATE units SET isDeleted = 1, updatedAt = ? WHERE id = ?', [t, rq.unitId], c);
      else if (rq.requestStatus === 'REJECTED') await exec('UPDATE units SET isDeleted = 0, updatedAt = ? WHERE id = ?', [t, rq.unitId], c);
      if (rq.spkId) await recalcSPK(rq.spkId, c);
    }
  });
  await logActivity(u, action === 'APPROVE' ? 'APPROVE_NEW_UNIT' : 'REJECT_NEW_UNIT', 'unit_requests', id,
    `${action === 'APPROVE' ? 'Menyetujui' : 'Menolak'} motor baru ${rq.stnkNoPolisi}${notes ? ': ' + notes : ''}`);
  await bumpVersion();
  res.json({ ok: true });
});

/** Data ringan untuk /data (tanpa foto). */
export async function loadExtras(u: any) {
  const checklistItems = (await query<any>('SELECT * FROM master_checklist ORDER BY sortOrder, itemName')).map(mapChecklist);
  const cols = `id, unitId, spkId, nomorSPK, stnkNoPolisi, noMesin, unitMekaarId, unitMekaar, cabangPNM, reason, notes,
    photoMotor IS NOT NULL AS hasPhotoMotor, photoBeritaAcara IS NOT NULL AS hasPhotoBeritaAcara, branchId, branchName,
    requestStatus, requestedBy, requestedByName, reviewedByName, reviewedAt, reviewNotes, createdAt, updatedAt`;
  const rows = isHO(u)
    ? await query<any>(`SELECT ${cols} FROM unit_requests ORDER BY createdAt DESC LIMIT 1000`)
    : await query<any>(`SELECT ${cols} FROM unit_requests WHERE branchId = ? ORDER BY createdAt DESC LIMIT 1000`, [u.branchId || '__none__']);
  const unitRequests = rows.map((x) => mapRow<any>({ ...x, hasPhotoMotor: !!Number(x.hasPhotoMotor), hasPhotoBeritaAcara: !!Number(x.hasPhotoBeritaAcara) }));
  return { checklistItems, unitRequests };
}

export default r;
