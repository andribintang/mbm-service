/**
 * Membuat tabel (idempotent) dan akun Super Admin awal.
 * Jalankan: `npm run migrate` (dev) atau `npm run migrate:prod` (setelah build).
 */
import './env';
import mysql from 'mysql2/promise';
import bcrypt from 'bcryptjs';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

/** Indeks tambahan untuk tabel yang sudah ada (MySQL 8 tidak punya CREATE INDEX IF NOT EXISTS). */
const INDEXES: [table: string, name: string, cols: string][] = [
  ['service_logs', 'idx_slog_unit', 'unitId'],
  ['service_logs', 'idx_slog_branch_time', 'branchId, timestamp'],
  ['activity_logs', 'idx_alog_branch_time', 'branchId, timestamp'],
  ['unit_movement_logs', 'idx_mlog_branch_time', 'branchId, changedAt'],
];
async function ensureIndexes(conn: mysql.Connection) {
  for (const [table, name, cols] of INDEXES) {
    const [rows] = await conn.query('SELECT 1 FROM information_schema.STATISTICS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = ? AND INDEX_NAME = ? LIMIT 1', [table, name]);
    if ((rows as any[]).length) continue;
    try {
      await conn.query(`CREATE INDEX ${name} ON ${table} (${cols})`);
      console.log(`✔ Indeks ${name} dibuat.`);
    } catch (e: any) {
      // Indeks hanya mempercepat; kegagalannya tidak boleh membatalkan deploy
      console.warn(`• Indeks ${name} dilewati: ${e.message}`);
    }
  }
}

/** Tepat setelah build, VPS (RAM 2 GB) bisa sangat sibuk sehingga MySQL lambat menjawab: coba beberapa kali. */
const RETRYABLE = new Set(['ETIMEDOUT', 'ECONNREFUSED', 'ECONNRESET', 'EAGAIN', 'ENOENT', 'PROTOCOL_CONNECTION_LOST', 'ER_CON_COUNT_ERROR']);
const MAX_TRIES = 6;
async function connect(opts: mysql.ConnectionOptions) {
  for (let i = 1; ; i++) {
    try {
      return await mysql.createConnection({ ...opts, connectTimeout: 30_000 });
    } catch (e: any) {
      if (i >= MAX_TRIES || !RETRYABLE.has(e?.code)) throw e;
      console.warn(`• Database belum menjawab (${e.code}), percobaan ${i}/${MAX_TRIES}. Mencoba lagi dalam 5 detik…`);
      await new Promise((r) => setTimeout(r, 5_000));
    }
  }
}

async function main() {
  const conn = await connect({
    // Socket Unix (disarankan di VPS): tanpa TCP, aman untuk auth caching_sha2_password MySQL 8
    ...(process.env.DB_SOCKET
      ? { socketPath: process.env.DB_SOCKET }
      : { host: process.env.DB_HOST || '127.0.0.1', port: Number(process.env.DB_PORT || 3306) }),
    user: process.env.DB_USER || 'root',
    password: process.env.DB_PASSWORD || '',
    database: process.env.DB_NAME || 'mbm_service',
    multipleStatements: true,
    timezone: 'Z',
  });

  const fileSql = path.resolve(process.cwd(), 'server/schema.sql');
  if (!fs.existsSync(fileSql)) throw new Error(`File skema tidak ditemukan: ${fileSql} (jalankan dari folder aplikasi)`);
  const sql = fs.readFileSync(fileSql, 'utf8');
  await conn.query(sql);
  console.log('✔ Skema database siap.');
  await ensureIndexes(conn);

  const email = (process.env.SEED_ADMIN_EMAIL || '').trim().toLowerCase();
  const password = process.env.SEED_ADMIN_PASSWORD || '';
  if (email && password) {
    const [rows] = await conn.query('SELECT uid FROM users WHERE email = ?', [email]);
    if ((rows as any[]).length === 0) {
      const t = new Date();
      await conn.query(
        `INSERT INTO users (uid, displayName, email, passwordHash, role, isActive, accountStatus, approvedAt, approvedBy, createdAt, updatedAt)
         VALUES (?, ?, ?, ?, 'SUPER_ADMIN', 1, 'ACTIVE', ?, 'Sistem', ?, ?)`,
        [crypto.randomUUID(), process.env.SEED_ADMIN_NAME || 'Super Admin', email, await bcrypt.hash(password, 10), t, t, t],
      );
      console.log(`✔ Super Admin dibuat: ${email}`);
    } else {
      console.log(`• Super Admin ${email} sudah ada, dilewati.`);
    }
  } else {
    console.log('• SEED_ADMIN_EMAIL / SEED_ADMIN_PASSWORD kosong, akun admin awal tidak dibuat.');
  }
  await conn.end();
}

main().catch((e) => {
  console.error('✖ Migrasi gagal:', e.message);
  process.exit(1);
});
