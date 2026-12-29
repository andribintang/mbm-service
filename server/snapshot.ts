/**
 * Snapshot data per cakupan (role + cabang) untuk GET /data.
 *
 * - Semua pengguna dengan cakupan sama memakai satu hasil query selama versi data belum berubah.
 * - Klien yang mengirim `?base=<snap>` hanya menerima baris yang berubah sejak snapshot itu.
 *   Perubahan dihitung dari isi baris (hash), bukan dari updatedAt, sehingga hapus massal,
 *   penggabungan master, dan perubahan hak akses cabang ikut terdeteksi.
 * - Bila snapshot dasar sudah tidak ada (mis. server baru restart), data penuh dikirim.
 */
import crypto from 'node:crypto';
import { promisify } from 'node:util';
import zlib from 'node:zlib';
import type { Response, Request } from 'express';
import { getVersion } from './db';

const gzipAsync = promisify(zlib.gzip) as (b: string, o?: zlib.ZlibOptions) => Promise<Buffer>;
const brotliAsync = promisify(zlib.brotliCompress) as (b: string, o?: zlib.BrotliOptions) => Promise<Buffer>;

type Encoding = 'br' | 'gzip';
/** Brotli ±40% lebih kecil dari gzip untuk data ini. Hasilnya disimpan, jadi dikompres sekali per versi. */
const compress = (enc: Encoding, s: string) => enc === 'br'
  ? brotliAsync(s, { params: { [zlib.constants.BROTLI_PARAM_QUALITY]: 5, [zlib.constants.BROTLI_PARAM_MODE]: zlib.constants.BROTLI_MODE_TEXT, [zlib.constants.BROTLI_PARAM_SIZE_HINT]: s.length } })
  : gzipAsync(s, { level: 6 });
function encodingOf(req: Request): Encoding | null {
  const a = String(req.headers['accept-encoding'] || '');
  return /\bbr\b/.test(a) ? 'br' : /\bgzip\b/.test(a) ? 'gzip' : null;
}

export type Sections = Record<string, any[]>;
export interface RawSnapshot { sections: Sections; values: Record<string, any> }

type HashMap = Map<string, string>;
interface Snap {
  id: string;
  version: number;
  at: number;
  hashes: Record<string, HashMap>;
  valueHashes: Record<string, string>;
  rows: number;
}
interface Current extends Snap {
  json: Record<string, Map<string, string>>;
  valueJson: Record<string, string>;
  bytes: number;
  packed: Partial<Record<Encoding, Promise<Buffer>>>;
}

/** Perubahan tanpa kenaikan versi (mis. lastLogin) paling lama tertunda selama ini. */
const TTL_MS = 60_000;
const KEEP_PER_SCOPE = 6;
/** Batas memori: PM2 me-restart aplikasi di 512 MB. */
const MAX_CURRENT_BYTES = 40 * 1024 * 1024;
const MAX_HASHED_ROWS = 150_000;
/** Banyak cabang memuat ulang bersamaan setelah satu perubahan: susun bergiliran agar memori tidak melonjak. */
const MAX_PARALLEL_BUILDS = 2;

/** Bagian yang baris barunya muncul di depan (terurut terbaru dulu). Harus sama dengan src/lib/delta.ts. */
export const FRONT_SECTIONS = new Set(['spks', 'users', 'notifications', 'serviceLogs', 'unitRequests']);
/** Bagian tanpa urutan baku: tidak perlu mengirim urutan id. */
const UNORDERED = new Set(['units']);

const hash = (s: string) => crypto.createHash('sha1').update(s).digest('base64').slice(0, 14);
const keyOf = (section: string) => (section === 'users' ? 'uid' : 'id');

const current = new Map<string, Current>(); // urutan Map = LRU
const history = new Map<string, Snap[]>();
const inflight = new Map<string, Promise<Current>>();

/**
 * Unit yang sama muncul di cakupan HO dan cabangnya: pakai satu string untuk isi yang sama.
 * Dikosongkan berkala agar baris versi lama tidak tertahan.
 */
let interned = new Map<string, [json: string, hash: string]>();
function rowJson(section: string, id: string, s: string): [string, string] {
  const k = section + id;
  const e = interned.get(k);
  if (e && e[0] === s) return e;
  const n: [string, string] = [s, hash(s)];
  if (interned.size > 60_000) interned = new Map();
  interned.set(k, n);
  return n;
}

function build(version: number, raw: RawSnapshot): Current {
  const c: Current = { id: crypto.randomUUID(), version, at: Date.now(), hashes: {}, valueHashes: {}, rows: 0, json: {}, valueJson: {}, bytes: 0, packed: {} };
  for (const [name, rows] of Object.entries(raw.sections)) {
    const j = new Map<string, string>(); const h: HashMap = new Map(); const k = keyOf(name);
    for (const r of rows) {
      const [s, hs] = rowJson(name, r[k], JSON.stringify(r));
      j.set(r[k], s); h.set(r[k], hs);
      c.bytes += s.length;
    }
    c.rows += rows.length;
    c.json[name] = j; c.hashes[name] = h;
  }
  for (const [name, v] of Object.entries(raw.values)) {
    const s = JSON.stringify(v ?? null);
    c.valueJson[name] = s; c.valueHashes[name] = hash(s); c.bytes += s.length;
  }
  return c;
}

function remember(scope: string, c: Current) {
  current.delete(scope); current.set(scope, c);
  let bytes = 0;
  for (const x of current.values()) bytes += x.bytes;
  for (const [k, x] of current) {
    if (bytes <= MAX_CURRENT_BYTES || k === scope) break;
    current.delete(k); bytes -= x.bytes;
  }
  const { id, version, at, hashes, valueHashes, rows } = c;
  const list = [{ id, version, at, hashes, valueHashes, rows }, ...(history.get(scope) || [])].slice(0, KEEP_PER_SCOPE);
  history.delete(scope); history.set(scope, list);
  let total = 0;
  for (const l of history.values()) for (const s of l) total += s.rows;
  for (const [k, l] of history) {
    if (total <= MAX_HASHED_ROWS) break;
    while (l.length > (k === scope ? 1 : 0) && total > MAX_HASHED_ROWS) total -= l.pop()!.rows;
    if (!l.length) history.delete(k);
  }
}

let building = 0;
const waiting: (() => void)[] = [];
async function limited<T>(fn: () => Promise<T>): Promise<T> {
  if (building >= MAX_PARALLEL_BUILDS) await new Promise<void>((r) => waiting.push(r));
  else building++;
  try { return await fn(); } finally {
    const next = waiting.shift();
    if (next) next(); else building--; // giliran diserahkan langsung ke antrean berikutnya
  }
}

async function getCurrent(scope: string, load: () => Promise<RawSnapshot>): Promise<Current> {
  // Versi dibaca SEBELUM data: perubahan yang masuk di tengah query akan terbaca sebagai versi baru
  const version = await getVersion();
  const c = current.get(scope);
  if (c && c.version === version && Date.now() - c.at < TTL_MS) { current.delete(scope); current.set(scope, c); return c; }
  const k = `${scope}|${version}`;
  let p = inflight.get(k);
  if (!p) {
    p = limited(async () => { const n = build(version, await load()); remember(scope, n); return n; }).finally(() => inflight.delete(k));
    inflight.set(k, p);
  }
  return p;
}

function fullJson(c: Current) {
  const parts = Object.entries(c.json).map(([n, m]) => `${JSON.stringify(n)}:[${[...m.values()].join(',')}]`);
  for (const [n, s] of Object.entries(c.valueJson)) parts.push(`${JSON.stringify(n)}:${s}`);
  return `{${parts.join(',')},"version":${c.version},"snap":"${c.id}"}`;
}

/** Perubahan dari snapshot lama ke `c`, atau null bila lebih hemat mengirim data penuh. */
function deltaJson(base: Snap, c: Current): string | null {
  const parts: string[] = [];
  let changed = 0;
  for (const [name, now] of Object.entries(c.hashes)) {
    const old = base.hashes[name];
    if (!old) return null;
    const set: string[] = []; const added: string[] = [];
    for (const [id, h] of now) {
      const o = old.get(id);
      if (o === h) continue;
      set.push(c.json[name].get(id)!);
      if (o === undefined) added.push(id);
    }
    const del = [...old.keys()].filter((id) => !now.has(id));
    let order: string[] | null = null;
    if (!UNORDERED.has(name)) {
      const kept = [...old.keys()].filter((id) => now.has(id));
      const guess = FRONT_SECTIONS.has(name) ? [...added, ...kept] : [...kept, ...added];
      let i = 0;
      for (const id of now.keys()) if (guess[i++] !== id) { order = [...now.keys()]; break; }
    }
    if (!set.length && !del.length && !order) continue;
    changed += set.length;
    parts.push(`${JSON.stringify(name)}:{"set":[${set.join(',')}],"del":${JSON.stringify(del)}${order ? `,"order":${JSON.stringify(order)}` : ''}}`);
  }
  if (changed > c.rows / 2) return null;
  const values = Object.entries(c.valueHashes).filter(([n, h]) => base.valueHashes[n] !== h).map(([n]) => `${JSON.stringify(n)}:${c.valueJson[n]}`);
  return `{"delta":true,"base":"${base.id}","snap":"${c.id}","version":${c.version},"sections":{${parts.join(',')}},"values":{${values.join(',')}}}`;
}

export async function sendSnapshot(req: Request, res: Response, scope: string, load: () => Promise<RawSnapshot>) {
  const c = await getCurrent(scope, load);
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.setHeader('Cache-Control', 'no-store');
  const baseId = String(req.query.base || '');
  const base = baseId ? history.get(scope)?.find((s) => s.id === baseId) : undefined;
  const delta = base && deltaJson(base, c);
  if (delta) return void res.end(delta); // dikompres middleware bila cukup besar
  const enc = encodingOf(req);
  if (!enc) return void res.end(fullJson(c));
  const buf = await (c.packed[enc] ??= compress(enc, fullJson(c)));
  res.setHeader('Vary', 'Accept-Encoding');
  res.setHeader('Content-Encoding', enc);
  res.setHeader('Content-Length', buf.length);
  res.end(buf);
}

/** Cache satu respons JSON publik per versi data, dengan ETag (304 bila tidak berubah). */
export function cachedJson(load: () => Promise<any>) {
  type Hit = { version: number; at: number; etag: string; json: string; packed: Partial<Record<Encoding, Promise<Buffer>>> };
  let hit: Hit | null = null;
  let pending: { version: number; p: Promise<Hit> } | null = null;
  return async (req: Request, res: Response) => {
    const version = await getVersion();
    let r = hit && hit.version === version && Date.now() - hit.at < TTL_MS ? hit : null;
    if (!r) {
      if (pending?.version !== version) {
        const p = (async () => {
          const data = await load();
          // ETag dari isi saja: perubahan versi yang tidak menyentuh data publik tetap dijawab 304
          const etag = `W/"${hash(JSON.stringify(data))}"`;
          const json = JSON.stringify({ ...data, version, serverTime: new Date().toISOString() });
          return { version, at: Date.now(), etag, json, packed: {} };
        })();
        const mine = { version, p };
        pending = mine;
        p.then((x) => { hit = x; }, () => {}).finally(() => { if (pending === mine) pending = null; });
      }
      r = await pending!.p;
    }
    res.setHeader('Cache-Control', 'no-cache');
    res.setHeader('ETag', r.etag);
    res.setHeader('Vary', 'Accept-Encoding');
    if (req.headers['if-none-match'] === r.etag) return void res.status(304).end();
    res.setHeader('Content-Type', 'application/json; charset=utf-8');
    const enc = encodingOf(req);
    if (!enc) return void res.end(r.json);
    const buf = await (r.packed[enc] ??= compress(enc, r.json));
    res.setHeader('Content-Encoding', enc);
    res.setHeader('Content-Length', buf.length);
    res.end(buf);
  };
}
