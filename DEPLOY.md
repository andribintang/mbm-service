# Panduan Deploy MBM Service ke VPS

Target:

| Item | Nilai |
| --- | --- |
| VPS | `103.163.139.254` (Ubuntu 24.04), akses `root` |
| Domain | `mbm.portalservis.web.id` (A record sudah mengarah ke IP VPS) |
| Port aplikasi | **3010** (port 3000 sudah dipakai gpdistro.com) |
| Folder aplikasi | `/var/www/mbm-service` |
| Database | MySQL, database `mbm_service`, user `mbm_user` |
| Proses | PM2, nama `mbm-service` |

> Panduan ini **tidak mengubah** konfigurasi gpdistro.com. MBM Service memakai file Nginx sendiri, port sendiri, database & user MySQL sendiri.

Semua perintah dijalankan di VPS sebagai `root`:

```bash
ssh root@103.163.139.254
```

---

## Cara cepat (otomatis)

Salin arsip kode ke VPS lalu jalankan `bash deploy/vps-setup.sh /root/mbm-service.tar.gz`. Skrip melakukan langkah 1-9 di bawah secara otomatis (idempotent), membuat `.env` dengan rahasia acak, dan menyimpan login Super Admin awal di `/root/mbm-admin-credentials.txt`.

## 1. Cek yang sudah terpasang

```bash
node -v            # butuh v20 atau lebih baru
npm -v
pm2 -v             # mungkin sudah ada (dipakai gpdistro.com)
nginx -v
mysql --version    # atau mariadb --version
ss -ltnp | grep -E ':3000|:3010|:3306'   # pastikan 3010 masih kosong
dig +short mbm.portalservis.web.id       # harus 103.163.139.254
```

Lewati langkah instalasi di bawah untuk komponen yang sudah ada.

### Pasang yang belum ada

```bash
# Node.js 22 LTS (lewati jika node -v sudah >= 20)
curl -fsSL https://deb.nodesource.com/setup_22.x | bash -
apt-get install -y nodejs

# PM2 (lewati jika sudah ada)
npm install -g pm2

# Nginx & Certbot
apt-get install -y nginx certbot python3-certbot-nginx

# MySQL 8 (lewati jika MySQL/MariaDB sudah terpasang)
apt-get install -y mysql-server
systemctl enable --now mysql
```

## 2. Buat database & user MySQL

Ganti `PASSWORD_KUAT_DB` dengan password acak (mis. hasil `openssl rand -base64 24`).

```bash
mysql -u root -p   # jika root MySQL tanpa password (default Ubuntu), cukup: mysql
```

```sql
CREATE DATABASE mbm_service CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
CREATE USER 'mbm_user'@'localhost' IDENTIFIED BY 'PASSWORD_KUAT_DB';
GRANT ALL PRIVILEGES ON mbm_service.* TO 'mbm_user'@'localhost';
FLUSH PRIVILEGES;
EXIT;
```

## 3. Ambil kode aplikasi

Repo `andribintang/mbm-service` bersifat private, jadi VPS perlu akses baca. Pilihan paling sederhana: **deploy key** (read-only).

```bash
ssh-keygen -t ed25519 -f ~/.ssh/mbm_deploy -N "" -C "mbm-vps-deploy"
cat ~/.ssh/mbm_deploy.pub
```

Salin isi kunci publik ke GitHub: repo **mbm-service → Settings → Deploy keys → Add deploy key** (tanpa centang *Allow write access*). Lalu:

```bash
cat >> ~/.ssh/config <<'EOF'
Host github-mbm
  HostName github.com
  User git
  IdentityFile ~/.ssh/mbm_deploy
EOF

mkdir -p /var/www && cd /var/www
git clone git@github-mbm:andribintang/mbm-service.git
cd mbm-service
git checkout main      # atau branch yang ingin dideploy
```

## 4. Konfigurasi `.env`

```bash
cp .env.example .env
nano .env
```

Isi minimal:

```env
PORT=3010
NODE_ENV=production
JWT_SECRET=<hasil: openssl rand -hex 32>
DB_HOST=127.0.0.1
DB_PORT=3306
DB_USER=mbm_user
DB_PASSWORD=PASSWORD_KUAT_DB
DB_NAME=mbm_service
SEED_ADMIN_EMAIL=email-admin-anda@domain.com
SEED_ADMIN_PASSWORD=<password awal super admin>
SEED_ADMIN_NAME=Super Admin
GEMINI_API_KEY=<API key Google AI Studio>   # untuk fitur Scan Plat AI
GEMINI_MODEL=gemini-4-hydrogen
```

```bash
chmod 600 .env
```

> **Scan Plat AI**: buat API key di https://aistudio.google.com/apikey lalu isi `GEMINI_API_KEY`. Jika kosong, aplikasi tetap jalan dan mekanik diminta input No. Polisi manual.

## 5. Install, build, migrasi database

```bash
npm ci
npm run build          # build React + bundle server ke dist/
npm run migrate:prod   # buat 12 tabel + akun Super Admin awal
```

Output yang diharapkan:

```
✔ Skema database siap.
✔ Super Admin dibuat: email-admin-anda@domain.com
```

## 6. Jalankan dengan PM2

```bash
pm2 start deploy/ecosystem.config.cjs
pm2 save
pm2 startup systemd    # jika belum pernah dijalankan untuk gpdistro.com
curl -s http://127.0.0.1:3010/api/health
# {"status":"ok","timestamp":"..."}
```

`pm2 ls` sekarang menampilkan `mbm-service` di samping proses gpdistro.com.

## 7. Nginx (site terpisah)

```bash
cp deploy/nginx-mbm.portalservis.web.id.conf /etc/nginx/sites-available/mbm.portalservis.web.id
ln -s /etc/nginx/sites-available/mbm.portalservis.web.id /etc/nginx/sites-enabled/
nginx -t && systemctl reload nginx
```

Cek: `curl -I http://mbm.portalservis.web.id` harus `200`.

## 8. SSL Let's Encrypt

```bash
certbot --nginx -d mbm.portalservis.web.id --redirect -m email-anda@domain.com --agree-tos -n
```

Certbot hanya menambahkan blok HTTPS pada file `mbm.portalservis.web.id`, tidak menyentuh site gpdistro.com. Perpanjangan otomatis sudah diatur oleh timer `certbot.timer` (`systemctl list-timers | grep certbot`).

Buka **https://mbm.portalservis.web.id**, login dengan akun Super Admin dari `.env`, lalu:

1. **Pengaturan** → isi nama perusahaan, logo, No. WA Admin HO.
2. **Master Cabang Bengkel** → tambah cabang AHASS.
3. **Manajemen Pengguna** → buat akun Admin HO / Admin Cabang / Mekanik (atau setujui pendaftaran).
4. **Import SPK Excel** → unggah file SPK dari PNM/HO.
5. Layar TV: **https://mbm.portalservis.web.id/dashboard/public** (tanpa login).

Setelah login pertama, ganti password Super Admin dari menu profil, lalu hapus `SEED_ADMIN_PASSWORD` dari `.env`.

## 9. Firewall (jika UFW aktif)

```bash
ufw status
ufw allow 'Nginx Full'   # 80 & 443; port 3010 TIDAK perlu dibuka (hanya diakses Nginx lokal)
```

## 10. Backup database harian

```bash
crontab -e
# tambahkan:
0 2 * * * bash /var/www/mbm-service/deploy/backup-db.sh
```

File backup tersimpan di `/var/backups/mbm-service` (14 hari terakhir). Restore:

```bash
gunzip -c /var/backups/mbm-service/mbm_YYYY-MM-DD_HHMM.sql.gz | mysql -u mbm_user -p mbm_service
```

## 11. Update aplikasi

```bash
bash /var/www/mbm-service/deploy/update.sh
```

Skrip ini membangun versi baru di folder terpisah (`/var/www/mbm-service-build`), menjalankan migrasi (aman diulang), lalu menukarnya ke folder aplikasi, `pm2 reload`, dan cek `/api/health`. Aplikasi yang berjalan tidak tersentuh sampai versi baru siap. Jika build/migrasi gagal, tidak ada yang berubah; jika versi baru tidak sehat, versi sebelumnya (`/var/www/mbm-service-prev`) langsung dipasang kembali.

### Deploy otomatis (disarankan)

Pasang sekali di VPS:

```bash
cd /var/www/mbm-service && git pull --ff-only && bash deploy/setup-autodeploy.sh
```

Timer systemd `mbm-autodeploy.timer` mengecek GitHub `main` tiap menit. Bila ada commit baru, `deploy/update.sh` dijalankan otomatis (±1–3 menit setelah merge). Tidak perlu SSH key atau secret di GitHub.

- Log: `tail -f /var/log/mbm-autodeploy.log`
- Status: `systemctl list-timers mbm-autodeploy.timer`
- Matikan: `systemctl disable --now mbm-autodeploy.timer`
- Commit yang gagal di-deploy tidak dicoba ulang terus-menerus; versi lama tetap berjalan sampai ada commit baru.

## Troubleshooting

| Gejala | Cek |
| --- | --- |
| 502 Bad Gateway | `pm2 logs mbm-service --lines 50`; pastikan `curl 127.0.0.1:3010/api/health` OK |
| `JWT_SECRET wajib diisi` | isi `JWT_SECRET` min. 24 karakter di `.env`, lalu `pm2 reload mbm-service --update-env` |
| `ER_ACCESS_DENIED_ERROR` | cek `DB_USER`/`DB_PASSWORD` di `.env` dan GRANT MySQL |
| Scan plat selalu minta input manual | `GEMINI_API_KEY` kosong/salah, atau model `GEMINI_MODEL` tidak tersedia untuk key tersebut |
| Upload Excel/foto gagal (413) | pastikan `client_max_body_size 25m;` ada di site Nginx |
| Port 3010 sudah terpakai | ganti `PORT` di `.env` + `deploy/ecosystem.config.cjs` + `proxy_pass` Nginx |
