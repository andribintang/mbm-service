import { Router } from 'express';
import fs from 'node:fs/promises';
import path from 'node:path';
import { query, exec, withTx, bumpVersion, type Conn } from '../db';
import { authenticate, requireRoles, type AuthedRequest } from '../auth';
import { logActivity } from '../services';

/** Pembersihan data uji (khusus Super Admin). Semua yang dihapus disimpan dulu ke file backup JSON di server. */
const r = Router();
r.use('/maintenance', authenticate, requireRoles('SUPER_ADMIN'));

const BACKUP_DIR = path.resolve(process.cwd(), 'backups');

interface Opts { purgeDeleted: boolean; logs: boolean; from: Date | null; to: Date | null; movement: boolean; activity: boolean }

function parseOpts(src: any): Opts | string {
  const d = (v: any) => (v ? new Date(String(v)) : null);
  const from = d(src?.from); const to = d(src?.to);
  if ((from && isNaN(+from)) || (to && isNaN(+to))) return 'Tanggal tidak valid.';
  const b = (v: any) => v === true || v === 'true' || v === '1';
  return { purgeDeleted: b(src?.purgeDeleted), logs: b(src?.logs), movement: b(src?.movement), activity: b(src?.activity), from, to };
}

/** Bangun potongan WHERE rentang waktu untuk kolom tertentu */
function range(col: string, o: Opts) {
  const w: string[] = []; const p: any[] = [];
  if (o.from) { w.push(`${col} >= ?`); p.push(o.from); }
  if (o.to) { w.push(`${col} < ?`); p.push(o.to); }
  return { sql: w.length ? w.join(' AND ') : '1=1', params: p };
}

/** Kumpulkan baris yang akan dihapus (dipakai pratinjau & eksekusi) */
async function collect(o: Opts, conn?: Conn) {
  const out: Record<string, any[]> = {};
  const deadUnitIds = new Set<string>();
  if (o.purgeDeleted) {
    out.spks = await query<any>('SELECT * FROM spks WHERE isDeleted = 1', [], conn);
    out.units = await query<any>('SELECT u.* FROM units u LEFT JOIN spks s ON s.id = u.spkId WHERE u.isDeleted = 1 OR s.id IS NULL OR s.isDeleted = 1', [], conn);
    out.units.forEach((u) => deadUnitIds.add(u.id));
  }
  const logs: any[] = [];
  if (o.logs) {
    const rg = range('timestamp', o);
    logs.push(...await query<any>(`SELECT * FROM service_logs WHERE ${rg.sql}`, rg.params, conn));
  }
  if (deadUnitIds.size) {
    const have = new Set(logs.map((l) => l.id));
    const ids = [...deadUnitIds];
    for (let i = 0; i < ids.length; i += 500) {
      const chunk = ids.slice(i, i + 500);
      (await query<any>(`SELECT * FROM service_logs WHERE unitId IN (${chunk.map(() => '?').join(',')})`, chunk, conn)).forEach((l) => !have.has(l.id) && logs.push(l));
    }
  }
  out.service_logs = logs;
  const mv: any[] = [];
  if (o.movement) {
    const rg = range('changedAt', o);
    mv.push(...await query<any>(`SELECT * FROM unit_movement_logs WHERE ${rg.sql}`, rg.params, conn));
  }
  if (deadUnitIds.size) {
    const have = new Set(mv.map((l) => l.id));
    const ids = [...deadUnitIds];
    for (let i = 0; i < ids.length; i += 500) {
      const chunk = ids.slice(i, i + 500);
      (await query<any>(`SELECT * FROM unit_movement_logs WHERE unitId IN (${chunk.map(() => '?').join(',')})`, chunk, conn)).forEach((l) => !have.has(l.id) && mv.push(l));
    }
  }
  out.unit_movement_logs = mv;
  if (o.activity) {
    const rg = range('timestamp', o);
    out.activity_logs = await query<any>(`SELECT * FROM activity_logs WHERE ${rg.sql}`, rg.params, conn);
  }
  return out;
}

const countsOf = (c: Record<string, any[]>) => Object.fromEntries(Object.entries(c).map(([k, v]) => [k, v.length]));

r.post('/maintenance/cleanup/preview', async (req: AuthedRequest, res) => {
  const o = parseOpts(req.body);
  if (typeof o === 'string') return res.status(400).json({ error: o });
  res.json({ counts: countsOf(await collect(o)) });
});

r.post('/maintenance/cleanup', async (req: AuthedRequest, res) => {
  const o = parseOpts(req.body);
  if (typeof o === 'string') return res.status(400).json({ error: o });
  if (String(req.body?.confirm || '').trim().toUpperCase() !== 'HAPUS') return res.status(400).json({ error: 'Ketik HAPUS untuk konfirmasi.' });
  const result = await withTx(async (c) => {
    const rows = await collect(o, c);
    // Backup semua baris yang akan dihapus
    await fs.mkdir(BACKUP_DIR, { recursive: true });
    const file = path.join(BACKUP_DIR, `cleanup-${new Date().toISOString().replace(/[:.]/g, '-')}.json`);
    await fs.writeFile(file, JSON.stringify({ createdAt: new Date().toISOString(), by: req.user!.displayName, options: o, rows }, null, 1));
    const del = async (table: string, key: string, list: any[]) => {
      for (let i = 0; i < list.length; i += 500) {
        const chunk = list.slice(i, i + 500).map((x) => x[key]);
        await exec(`DELETE FROM ${table} WHERE ${key} IN (${chunk.map(() => '?').join(',')})`, chunk, c);
      }
    };
    await del('service_logs', 'id', rows.service_logs || []);
    await del('unit_movement_logs', 'id', rows.unit_movement_logs || []);
    if (rows.units?.length) {
      // Lepaskan kaitan pengajuan motor baru ke unit yang dihapus permanen
      const ids = rows.units.map((u) => u.id);
      for (let i = 0; i < ids.length; i += 500) {
        const chunk = ids.slice(i, i + 500);
        await exec(`UPDATE unit_requests SET unitId = NULL WHERE unitId IN (${chunk.map(() => '?').join(',')})`, chunk, c);
      }
    }
    await del('units', 'id', rows.units || []);
    await del('spks', 'id', rows.spks || []);
    await del('activity_logs', 'id', rows.activity_logs || []);
    return { counts: countsOf(rows), backupFile: path.relative(process.cwd(), file) };
  });
  await logActivity(req.user!, 'DATA_CLEANUP', 'system', null,
    `Bersihkan data: ${Object.entries(result.counts).map(([k, v]) => `${k} ${v}`).join(', ')}. Backup: ${result.backupFile}`);
  await bumpVersion();
  res.json(result);
});

export default r;
