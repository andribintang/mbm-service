/**
 * Membuat tabel (idempotent) dan akun Super Admin awal.
 * Jalankan: `npm run migrate` (dev) atau `npm run migrate:prod` (setelah build).
 */
import 'dotenv/config';
import mysql from 'mysql2/promise';
import bcrypt from 'bcryptjs';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

async function main() {
  const conn = await mysql.createConnection({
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
