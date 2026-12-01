import mysql from 'mysql2/promise';
import crypto from 'node:crypto';
import 'dotenv/config';

export const pool = mysql.createPool({
  // Socket Unix (disarankan di VPS): tanpa TCP, aman untuk auth caching_sha2_password MySQL 8
  ...(process.env.DB_SOCKET
    ? { socketPath: process.env.DB_SOCKET }
    : { host: process.env.DB_HOST || '127.0.0.1', port: Number(process.env.DB_PORT || 3306) }),
  user: process.env.DB_USER || 'root',
  password: process.env.DB_PASSWORD || '',
  database: process.env.DB_NAME || 'mbm_service',
  waitForConnections: true,
  connectionLimit: 10,
  timezone: 'Z',
  charset: 'utf8mb4',
  multipleStatements: false,
});

export type Conn = mysql.Pool | mysql.PoolConnection;

export async function query<T = any>(sql: string, params: any[] = [], conn: Conn = pool): Promise<T[]> {
  const [rows] = await conn.query(sql, params);
  return rows as T[];
}

export async function exec(sql: string, params: any[] = [], conn: Conn = pool) {
  const [res] = await conn.query(sql, params);
  return res as mysql.ResultSetHeader;
}

export async function one<T = any>(sql: string, params: any[] = [], conn: Conn = pool): Promise<T | null> {
  const rows = await query<T>(sql, params, conn);
  return rows[0] ?? null;
}

export async function withTx<T>(fn: (conn: mysql.PoolConnection) => Promise<T>): Promise<T> {
  const conn = await pool.getConnection();
  try {
    await conn.beginTransaction();
    const out = await fn(conn);
    await conn.commit();
    return out;
  } catch (e) {
    await conn.rollback();
    throw e;
  } finally {
    conn.release();
  }
}

export const uuid = () => crypto.randomUUID();
export const now = () => new Date();

/** Kolom boolean (TINYINT) & JSON (TEXT) per tabel, untuk konversi baris DB -> objek API. */
const BOOL_COLS = new Set(['isActive', 'isClosed', 'isDeleted', 'isOutsideSpk', 'isAdditional']);
const JSON_COLS = new Set(['assignedBranches', 'targetRoles', 'readBy', 'data', 'checklist', 'mapping', 'before', 'after']);
const NUM_COLS = new Set(['completionPercentage']);

export function mapRow<T = any>(row: any): T {
  const out: any = {};
  for (const [k, v] of Object.entries(row)) {
    if (BOOL_COLS.has(k)) out[k] = !!v;
    else if (JSON_COLS.has(k)) {
      if (v == null || v === '') out[k] = k === 'data' || k === 'before' || k === 'after' ? null : k === 'mapping' ? {} : [];
      else {
        try { out[k] = JSON.parse(String(v)); } catch { out[k] = v; }
      }
    } else if (NUM_COLS.has(k)) out[k] = Number(v);
    else out[k] = v;
  }
  return out as T;
}

export const mapRows = <T = any>(rows: any[]): T[] => rows.map((r) => mapRow<T>(r));

/** Naikkan versi data agar client yang polling memuat ulang. */
export async function bumpVersion(conn: Conn = pool) {
  await exec('UPDATE sync_state SET version = version + 1 WHERE id = 1', [], conn);
}

export async function getVersion(): Promise<number> {
  const r = await one<{ version: number }>('SELECT version FROM sync_state WHERE id = 1');
  return Number(r?.version ?? 0);
}

/** Bangun INSERT dari objek (kolom = key). */
export async function insert(table: string, obj: Record<string, any>, conn: Conn = pool) {
  const keys = Object.keys(obj);
  const sql = `INSERT INTO ${table} (${keys.map((k) => '`' + k + '`').join(',')}) VALUES (${keys.map(() => '?').join(',')})`;
  return exec(sql, keys.map((k) => serialize(obj[k])), conn);
}

export async function update(table: string, idCol: string, id: string, obj: Record<string, any>, conn: Conn = pool) {
  const keys = Object.keys(obj);
  if (!keys.length) return;
  const sql = `UPDATE ${table} SET ${keys.map((k) => '`' + k + '` = ?').join(',')} WHERE \`${idCol}\` = ?`;
  return exec(sql, [...keys.map((k) => serialize(obj[k])), id], conn);
}

function serialize(v: any) {
  if (v === undefined) return null;
  if (typeof v === 'boolean') return v ? 1 : 0;
  if (v instanceof Date) return v;
  if (v !== null && typeof v === 'object') return JSON.stringify(v);
  return v;
}

/** Ambil hanya field yang diizinkan dari body request. */
export function pick<T extends Record<string, any>>(body: any, fields: readonly string[]): Partial<T> {
  const out: any = {};
  for (const f of fields) if (body && body[f] !== undefined) out[f] = body[f];
  return out;
}
