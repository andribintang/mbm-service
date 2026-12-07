import { insert, query, one, exec, uuid, now, type Conn, pool } from './db';
import type { User } from '../src/types';

export async function logActivity(
  user: Partial<User> | null,
  action: string,
  entity: string,
  entityId: string | null,
  details: string,
  before?: unknown,
  after?: unknown,
  conn: Conn = pool,
) {
  await insert(
    'activity_logs',
    {
      id: uuid(),
      userUid: user?.uid ?? null,
      userName: user?.displayName ?? 'Sistem',
      role: user?.role ?? null,
      branchId: user?.branchId ?? null,
      action,
      entity,
      entityId,
      before: before === undefined ? null : before,
      after: after === undefined ? null : after,
      // Aksi selama "Login sebagai" tetap tercatat atas nama Super Admin yang melakukannya
      details: user?.impersonatedBy ? `${details} [via Super Admin ${user.impersonatedBy.displayName}]` : details,
      timestamp: now(),
    },
    conn,
  );
}

export async function notify(
  n: {
    type: string;
    title: string;
    message: string;
    targetRoles: string[];
    targetBranchId?: string | null;
    targetBranchName?: string | null;
    data?: unknown;
    targetMenu?: string;
  },
  conn: Conn = pool,
) {
  await insert(
    'notifications',
    {
      id: uuid(),
      type: n.type,
      title: n.title,
      message: n.message,
      targetRoles: n.targetRoles,
      targetBranchId: n.targetBranchId ?? null,
      targetBranchName: n.targetBranchName ?? null,
      readBy: [],
      data: n.data ?? null,
      targetMenu: n.targetMenu ?? null,
      createdAt: now(),
    },
    conn,
  );
}

/**
 * Hitung ulang metrik SPK dari tabel units.
 * Hanya menulis jika ada perubahan (padanan "quota guard" pada blueprint).
 */
export async function recalcSPK(spkId: string, conn: Conn = pool) {
  const spk = await one<any>('SELECT * FROM spks WHERE id = ?', [spkId], conn);
  if (!spk || spk.isDeleted) return;
  const rows = await query<any>(
    `SELECT status, branchId FROM units WHERE spkId = ? AND isDeleted = 0`,
    [spkId],
    conn,
  );
  const total = rows.length;
  const sudah = rows.filter((r) => r.status === 'SUDAH SERVIS').length;
  const gagal = rows.filter((r) => r.status === 'TIDAK DAPAT DISERVIS').length;
  const belum = total - sudah - gagal;
  const pct = total ? Math.round(((sudah + gagal) / total) * 10000) / 100 : 0;
  // Cabang SPK = bengkel yang ditugaskan + bengkel pemilik unit
  const assigned = (await query<any>('SELECT branchId FROM spk_branches WHERE spkId = ?', [spkId], conn)).map((x) => x.branchId);
  const branches = Array.from(new Set([...assigned, ...rows.map((r) => r.branchId).filter(Boolean)]));
  const unassigned = rows.filter((r) => !r.branchId && !assigned.length).length;

  let status: string;
  if (spk.isClosed) status = 'CLOSED';
  else if (spk.statusSPK === 'NON AKTIF') status = 'NON AKTIF';
  else if (total > 0 && belum === 0) status = 'SELESAI';
  else if (sudah + gagal > 0) status = 'PROGRESS';
  else status = 'BELUM DIMULAI';

  const prevBranches = (() => {
    try { return JSON.parse(spk.assignedBranches || '[]'); } catch { return []; }
  })();

  const changed =
    spk.totalUnit !== total ||
    spk.totalSudahServis !== sudah ||
    spk.totalBelumServis !== belum ||
    spk.totalTidakDapatDiservis !== gagal ||
    spk.unassignedCount !== unassigned ||
    Number(spk.completionPercentage) !== pct ||
    spk.statusSPK !== status ||
    JSON.stringify([...prevBranches].sort()) !== JSON.stringify([...branches].sort());

  if (!changed) return;
  await exec(
    `UPDATE spks SET totalUnit=?, totalSudahServis=?, totalBelumServis=?, totalTidakDapatDiservis=?,
     unassignedCount=?, completionPercentage=?, statusSPK=?, assignedBranches=?, updatedAt=? WHERE id=?`,
    [total, sudah, belum, gagal, unassigned, pct, status, JSON.stringify(branches), now(), spkId],
    conn,
  );
}

/** Tanggal lokal (YYYY-MM-DD) dari string apapun; aman dari geser timezone. */
export function normalizeDate(v: unknown): string {
  if (v == null || v === '') return '';
  if (typeof v === 'number') {
    // serial date Excel
    const d = new Date(Math.round((v - 25569) * 86400 * 1000));
    return d.toISOString().slice(0, 10);
  }
  const s = String(v).trim();
  let m = s.match(/^(\d{4})-(\d{1,2})-(\d{1,2})/);
  if (m) return `${m[1]}-${m[2].padStart(2, '0')}-${m[3].padStart(2, '0')}`;
  m = s.match(/^(\d{1,2})[/.-](\d{1,2})[/.-](\d{2,4})/);
  if (m) {
    const y = m[3].length === 2 ? '20' + m[3] : m[3];
    return `${y}-${m[2].padStart(2, '0')}-${m[1].padStart(2, '0')}`;
  }
  return '';
}

/** Tambah n bulan ke YYYY-MM-DD; tanggal dipotong ke akhir bulan. */
export function addMonthsYMD(ymd: string | null | undefined, n: number): string {
  const m = String(ymd || '').match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (!m) return '';
  const idx = Number(m[1]) * 12 + Number(m[2]) - 1 + n;
  const y = Math.floor(idx / 12), mo = (idx % 12) + 1;
  const last = new Date(Date.UTC(y, mo, 0)).getUTCDate();
  return `${y}-${String(mo).padStart(2, '0')}-${String(Math.min(Number(m[3]), last)).padStart(2, '0')}`;
}

export const normPlate = (s: unknown) => String(s ?? '').toUpperCase().replace(/[^A-Z0-9]/g, '');
export const formatPlate = (s: unknown) => {
  const p = normPlate(s);
  const m = p.match(/^([A-Z]{1,2})(\d{1,4})([A-Z]{0,3})$/);
  return m ? [m[1], m[2], m[3]].filter(Boolean).join(' ') : String(s ?? '').toUpperCase().trim();
};
