# MBM Service — PT Bintang Motor

Sistem digitalisasi, eksekusi lapangan, dan monitoring real-time SPK servis armada sepeda motor **PNM Mekaar**, dibangun dari `BLUEPRINT-MBM SERVICE.md` dengan **MySQL** sebagai database (pengganti Firebase/Firestore di blueprint).

## Stack

| Lapisan | Teknologi |
| --- | --- |
| Frontend | React 19 + TypeScript + Vite 6 + Tailwind CSS 4 + Recharts + lucide-react |
| Excel | SheetJS (`xlsx`) — impor wizard 8 langkah & ekspor standar 18 kolom |
| Backend | Express 5 (Node.js), port **3010** |
| Database | MySQL 8 / MariaDB 10.6+ (`mysql2`), 12 tabel + `sync_state` |
| Auth | Email + password (bcrypt) dengan JWT, RBAC 4 role |
| AI OCR | Google GenAI SDK (`GEMINI_MODEL`, default `gemini-4-hydrogen`) via `POST /api/scan-plate` |

### Perbedaan dari blueprint (Firebase → MySQL)

- **Auth**: Firebase Auth diganti tabel `users` + JWT. Pendaftaran → `PENDING_APPROVAL` → disetujui Admin HO. Admin membuat akun langsung dari server (tidak perlu *secondary auth instance*). Reset password: admin menetapkan password baru.
- **Real-time**: `onSnapshot` diganti *version polling*. Setiap penulisan menaikkan `sync_state.version`; client mengecek `GET /api/version` tiap 5 detik dan memuat ulang data bila berubah. Public TV Dashboard memakai interval auto-refresh dari Pengaturan.
- **Local-first**: data terakhir disimpan di `localStorage` sehingga UI langsung tampil saat dibuka.
- **Soft-delete tombstone**: `spks.isDeleted` + `units.isDeleted`; rekalkulasi metrik hanya menulis bila angka berubah.
- **Batch**: impor berjalan dalam satu transaksi MySQL (tidak ada batas 500 operasi seperti Firestore).
- **Keamanan**: semua aturan akses (RBAC + scope cabang) ditegakkan di server, bukan di `firestore.rules`.

## Fitur

- **Portal Admin/HO**: Dashboard KPI (grafik cabang/area/donat/tren), Control Tower, Master SPK (Close/Reopen/Non-Aktif/Soft-delete), Data Kendaraan (filter, multi-select, bulk status form & Excel, bulk pindah Unit Mekaar, data belum lengkap), Import Wizard 8 langkah (auto-mapping, template tersimpan, anti-duplikasi `SPK + Nopol + Mesin`, pilih 1 SPK target, alokasi multi-cabang, UPDATE/SKIP), Master Cabang/PNM/Unit Mekaar, Manajemen Pengguna (4 tab + approval), Audit Trail & riwayat perpindahan unit, Pengaturan perusahaan & backup JSON.
- **Portal Mekanik (mobile-first)**: Beranda, Daftar SPK, daftar motor + filter status, Scan Plat (kamera/unggah → AI OCR → cari unit), detail unit + kontak PIC (telepon/WA), Proses Servis (checklist), Lapor Kendala (tanggal kunjungan), pindah kantor Unit Mekaar, Riwayat (Saya/Semua), Profil.
- **Public TV Dashboard** `/dashboard/public` (juga `?page=public-dashboard` / `?mode=public`): Light/Dark, auto-refresh, filter Cabang/Cabang PNM/Status SPK (opsi dihitung dari seluruh SPK non-deleted), live search, drill-down KPI, leaderboard cabang & mekanik.
- **Aturan tanggal**: `SUDAH SERVIS` → `tglSvc` terisi; `TIDAK DAPAT DISERVIS` → `tglSvc` **selalu dikosongkan**, `tanggalKunjungan` terisi. Tanggal disimpan sebagai `YYYY-MM-DD` (bebas geser timezone).
- **CopyButton** di semua kolom No. Polisi & No. Mesin.

## Pengembangan lokal

```bash
cp .env.example .env      # isi koneksi MySQL lokal & SEED_ADMIN_*
npm install
npm run migrate           # buat tabel + Super Admin
npm run dev               # http://127.0.0.1:3010 (Express + Vite middleware)
npm run lint              # type check
npm run build && npm start
```

Untuk Windows/XAMPP: gunakan MySQL/MariaDB bawaan XAMPP (`DB_USER=root`, `DB_PASSWORD=` kosong) dan jalankan perintah di atas dari terminal (Node.js 20+ wajib terpasang). `npm start` berjalan di Windows maupun Linux.

## Deploy

Lihat **[DEPLOY.md](DEPLOY.md)** — VPS Ubuntu 24.04, Nginx reverse proxy, SSL Let's Encrypt, MySQL, PM2, domain `mbm.portalservis.web.id`.

## Struktur

```
server/
  index.ts            Express app, static serving produksi
  db.ts               pool mysql2 + helper
  auth.ts             JWT + RBAC
  services.ts         audit log, notifikasi, rekalkulasi SPK, normalisasi tanggal/plat
  schema.sql          skema database
  migrate.ts          migrasi + seed Super Admin
  routes/core.ts      auth, data ter-scope, settings, notifikasi, log, backup, public dashboard
  routes/master.ts    master cabang/PNM/unit Mekaar, pengguna, template mapping
  routes/operations.ts SPK, unit, status servis, pindah unit, bulk, impor
  routes/scan.ts      /api/scan-plate (Gemini)
src/
  types.ts            tipe & konstanta bersama
  lib/                api client, store (sync), utils (tanggal, ekspor 18 kolom)
  components/         Login, PublicDashboard, units (tabel & modal unit), ui kit
  components/admin/   portal admin & HO
  components/mechanic/ portal mekanik
deploy/               nginx, PM2, update.sh, backup-db.sh
```

## API ringkas

| Method | Endpoint | Akses |
| --- | --- | --- |
| GET | `/api/health`, `/api/version`, `/api/settings`, `/api/public/dashboard` | publik |
| POST | `/api/auth/login`, `/api/auth/register` | publik |
| GET | `/api/data` | login (ter-scope cabang) |
| POST | `/api/scan-plate` | login |
| POST | `/api/units/:id/status`, `/api/units/:id/move` | login (cabang sendiri) |
| POST | `/api/units/bulk-status`, `/api/units/bulk-move` | Admin HO/Cabang |
| POST/PUT/DELETE | `/api/spks…`, `/api/units…`, `/api/import`, master, `/api/users…`, `/api/settings` | Super Admin / Admin HO |
| DELETE | `/api/spks/:id`, `/api/users/:uid` | Super Admin |
