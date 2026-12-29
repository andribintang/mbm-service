import { query, insert, exec, update, uuid, now, type Conn } from './db';

/** Kunci pencocokan nama: huruf kecil, tanpa spasi & tanda baca. "M.SNMW- Siantan" = "m.snmw-siantan" = "MSNMW Siantan". */
export const nameKey = (s: unknown) => String(s ?? '').toLowerCase().replace(/[^a-z0-9]/g, '');

const blank = (v: unknown) => v === null || v === undefined || String(v).trim() === '';

/**
 * Isi master yang dipakai berulang dalam satu proses massal, agar tabel master tidak dibaca ulang per baris.
 * Hanya berlaku selama satu transaksi; buat baru bila transaksi dibatalkan.
 */
export class MasterCache {
  pnm: Map<string, string> | null = null;
  mekaar: Map<string, any> | null = null;
}

async function pnmMap(conn: Conn, cache?: MasterCache) {
  if (cache?.pnm) return cache.pnm;
  const m = new Map<string, string>();
  for (const x of await query<any>('SELECT cabangPNM FROM master_cabang_pnm', [], conn)) {
    const k = nameKey(x.cabangPNM);
    if (!m.has(k)) m.set(k, x.cabangPNM);
  }
  if (cache) cache.pnm = m;
  return m;
}

async function mekaarMap(conn: Conn, cache?: MasterCache) {
  if (cache?.mekaar) return cache.mekaar;
  const m = new Map<string, any>();
  for (const x of await query<any>('SELECT * FROM master_unit_mekaar', [], conn)) {
    const k = nameKey(x.unitMekaarName);
    if (!m.has(k)) m.set(k, x);
  }
  if (cache) cache.mekaar = m;
  return m;
}

/** Cari Cabang PNM dengan nama mirip, buat jika belum ada. Mengembalikan nama baku (yang tersimpan di master). */
export async function ensureCabangPNM(name: string | null | undefined, by: string, conn: Conn, cache?: MasterCache): Promise<string | null> {
  const n = String(name ?? '').trim();
  const k = nameKey(n);
  if (!k) return null;
  const all = await pnmMap(conn, cache);
  const hit = all.get(k);
  if (hit) return hit;
  const t = now();
  await exec('INSERT IGNORE INTO master_cabang_pnm (id, cabangPNM, isActive, createdByName, createdAt, updatedAt) VALUES (?,?,1,?,?,?)', [uuid(), n, by, t, t], conn);
  all.set(k, n);
  return n;
}

const MEKAAR_INFO = ['cabangPNM', 'area', 'region', 'picMekaar', 'contactPerson'] as const;
const MEKAAR_LATEST = ['area', 'region'] as const;

/**
 * Cari Unit Mekaar dengan nama mirip, buat jika belum ada.
 * Jika sudah ada, kolom yang masih kosong dilengkapi dari data baru (data yang sudah terisi tidak ditimpa),
 * kecuali Region & Area yang selalu diperbarui bila data baru mengisinya.
 */
export async function ensureUnitMekaar(name: string | null | undefined, extra: any, conn: Conn, cache?: MasterCache) {
  const n = String(name ?? '').trim();
  const k = nameKey(n);
  if (!k) return null;
  const all = await mekaarMap(conn, cache);
  const ex = all.get(k);
  if (ex) {
    const fill: any = {};
    for (const f of MEKAAR_INFO) if (blank(ex[f]) && !blank(extra?.[f])) fill[f] = String(extra[f]).trim();
    // Region & Area mengikuti data terbaru dari Excel (bila diisi)
    for (const f of MEKAAR_LATEST) if (!blank(extra?.[f]) && String(extra[f]).trim() !== String(ex[f] ?? '')) fill[f] = String(extra[f]).trim();
    if (Object.keys(fill).length) {
      await update('master_unit_mekaar', 'id', ex.id, { ...fill, updatedAt: now() }, conn);
      Object.assign(ex, fill);
    }
    return ex;
  }
  const t = now();
  const row: any = { id: uuid(), unitMekaarName: n, isActive: true, createdAt: t, updatedAt: t };
  for (const f of MEKAAR_INFO) row[f] = blank(extra?.[f]) ? null : String(extra[f]).trim();
  await insert('master_unit_mekaar', row, conn);
  all.set(k, row);
  return row;
}

