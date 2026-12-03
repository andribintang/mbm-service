#!/usr/bin/env bash
# =============================================================================
# Instalasi / update otomatis MBM Service di VPS Ubuntu (aman diulang).
#
#   bash vps-setup.sh /root/mbm-service.tar.gz
#
# - Tidak menyentuh aplikasi lain (gpdistro.com): port 3010, site Nginx sendiri,
#   database & user MySQL sendiri. Node.js yang sudah ada TIDAK di-upgrade.
# - Rahasia (.env, password DB, JWT, password Super Admin) dibuat acak di VPS
#   dan hanya disimpan di VPS (/var/www/mbm-service/.env & /root/mbm-admin-credentials.txt).
# =============================================================================
set -euo pipefail

DOMAIN="mbm.portalservis.web.id"
APP_DIR="/var/www/mbm-service"
PORT=3010
DB_NAME="mbm_service"
DB_USER="mbm_user"
ADMIN_EMAIL="admin@${DOMAIN}"
TARBALL="${1:-/root/mbm-service.tar.gz}"
SITE="/etc/nginx/sites-available/${DOMAIN}"

log()  { echo -e "\n\033[1;32m==> $*\033[0m"; }
warn() { echo -e "\033[1;33m[!] $*\033[0m"; }
die()  { echo -e "\033[1;31m[GAGAL] $*\033[0m"; exit 1; }
rand() { openssl rand -hex "${1:-24}"; }

[ "$(id -u)" = "0" ] || die "Jalankan sebagai root."
[ -f "$TARBALL" ] || die "File $TARBALL tidak ditemukan."
export DEBIAN_FRONTEND=noninteractive

log "1/9 Pemeriksaan awal"
. /etc/os-release; echo "OS: $PRETTY_NAME"
if ss -ltnp | grep -q ":${PORT} " && ! (command -v pm2 >/dev/null && pm2 describe mbm-service >/dev/null 2>&1); then
  ss -ltnp | grep ":${PORT} " || true
  die "Port ${PORT} sudah dipakai aplikasi lain."
fi
if ss -ltnp | grep -qE ':80 ' && ! ss -ltnp | grep -E ':80 ' | grep -q nginx; then
  ss -ltnp | grep -E ':80 ' || true
  die "Port 80 dipakai server web selain Nginx. Hentikan, panduan ini khusus Nginx."
fi

log "2/9 Node.js, PM2, Nginx, Certbot"
if command -v node >/dev/null; then
  NODE_MAJOR=$(node -p 'process.versions.node.split(".")[0]')
  echo "Node.js $(node -v) sudah ada (tidak diubah)."
  [ "$NODE_MAJOR" -ge 20 ] || die "Node.js $(node -v) terlalu lama (butuh >= 20). Tidak di-upgrade otomatis agar gpdistro.com aman."
else
  curl -fsSL https://deb.nodesource.com/setup_22.x | bash -
  apt-get install -y nodejs
fi
command -v pm2 >/dev/null || npm install -g pm2
command -v nginx >/dev/null || apt-get install -y nginx
command -v certbot >/dev/null || apt-get install -y certbot python3-certbot-nginx
dpkg -s python3-certbot-nginx >/dev/null 2>&1 || apt-get install -y python3-certbot-nginx

log "3/9 MySQL"
if ! command -v mysql >/dev/null; then
  apt-get install -y mysql-server
  systemctl enable --now mysql
fi
mysql -e "SELECT 1" >/dev/null 2>&1 || die "Tidak bisa login MySQL sebagai root via socket. Buat database manual (lihat DEPLOY.md langkah 2), isi .env, lalu jalankan ulang."
mysql --version

log "4/9 Salin kode ke ${APP_DIR}"
mkdir -p "$APP_DIR"
ENV_BACKUP=""
[ -f "$APP_DIR/.env" ] && ENV_BACKUP=$(mktemp) && cp "$APP_DIR/.env" "$ENV_BACKUP"
find "$APP_DIR" -mindepth 1 -maxdepth 1 ! -name node_modules ! -name .env -exec rm -rf {} +
tar -xzf "$TARBALL" -C "$APP_DIR"
[ -n "$ENV_BACKUP" ] && cp "$ENV_BACKUP" "$APP_DIR/.env" && rm -f "$ENV_BACKUP"
cd "$APP_DIR"

log "5/9 Database & .env"
if [ ! -f .env ]; then
  DB_PASS="Mbm-$(rand 16)-Z9"   # memenuhi validate_password (huruf besar, kecil, angka, simbol)
  ADMIN_PASS=$(rand 6)
  cat > .env <<EOF
PORT=${PORT}
NODE_ENV=production
JWT_SECRET=$(rand 32)
JWT_EXPIRES_IN=7d
DB_HOST=127.0.0.1
DB_PORT=3306
DB_USER=${DB_USER}
DB_PASSWORD=${DB_PASS}
DB_NAME=${DB_NAME}
SEED_ADMIN_EMAIL=${ADMIN_EMAIL}
SEED_ADMIN_PASSWORD=${ADMIN_PASS}
SEED_ADMIN_NAME="Super Admin"
GEMINI_API_KEY=
GEMINI_MODEL=gemini-4-hydrogen
EOF
  chmod 600 .env
  umask 077
  cat > /root/mbm-admin-credentials.txt <<EOF
MBM Service - login awal Super Admin
URL      : https://${DOMAIN}
Email    : ${ADMIN_EMAIL}
Password : ${ADMIN_PASS}
Segera ganti password dari menu Profil setelah login.
EOF
  echo "File .env baru dibuat. Kredensial admin: /root/mbm-admin-credentials.txt"
else
  echo ".env sudah ada, dipakai ulang."
fi
SOCK=/var/run/mysqld/mysqld.sock
if [ -S "$SOCK" ] && ! grep -q '^DB_SOCKET=' .env; then
  echo "DB_SOCKET=${SOCK}" >> .env   # koneksi via socket: hindari error caching_sha2_password tanpa TLS
fi
set -a; . ./.env; set +a
mysql <<SQL
CREATE DATABASE IF NOT EXISTS \`${DB_NAME}\` CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
CREATE USER IF NOT EXISTS '${DB_USER}'@'localhost' IDENTIFIED BY '${DB_PASSWORD}';
ALTER USER '${DB_USER}'@'localhost' IDENTIFIED BY '${DB_PASSWORD}';
GRANT ALL PRIVILEGES ON \`${DB_NAME}\`.* TO '${DB_USER}'@'localhost';
FLUSH PRIVILEGES;
SQL

log "6/9 Install dependensi & build"
npm ci --include=dev --no-audit --no-fund
npm run build
npm run migrate:prod

log "7/9 Jalankan dengan PM2"
if pm2 describe mbm-service >/dev/null 2>&1; then
  pm2 reload deploy/ecosystem.config.cjs --update-env
else
  pm2 start deploy/ecosystem.config.cjs
fi
pm2 save
systemctl is-enabled pm2-root >/dev/null 2>&1 || pm2 startup systemd -u root --hp /root >/dev/null
for i in $(seq 1 15); do curl -fs "http://127.0.0.1:${PORT}/api/health" >/dev/null && break; sleep 1; done
curl -fs "http://127.0.0.1:${PORT}/api/health" || { pm2 logs mbm-service --lines 40 --nostream; die "Aplikasi tidak merespons di port ${PORT}."; }
echo

log "8/9 Nginx site ${DOMAIN}"
if [ ! -f "$SITE" ]; then
  cp deploy/nginx-mbm.portalservis.web.id.conf "$SITE"
  ln -sf "$SITE" "/etc/nginx/sites-enabled/${DOMAIN}"
  if ! nginx -t; then
    rm -f "/etc/nginx/sites-enabled/${DOMAIN}" "$SITE"
    die "Konfigurasi Nginx tidak valid, site MBM dibatalkan (site lain tidak diubah)."
  fi
  systemctl reload nginx
else
  echo "Site Nginx sudah ada, tidak diubah."
fi
command -v ufw >/dev/null && ufw status | grep -q "Status: active" && ufw allow 'Nginx Full' >/dev/null || true

log "9/9 SSL Let's Encrypt"
if [ -d "/etc/letsencrypt/live/${DOMAIN}" ]; then
  echo "Sertifikat sudah ada."
else
  certbot --nginx -d "$DOMAIN" --redirect --agree-tos -n --register-unsafely-without-email \
    || warn "Certbot gagal. Pastikan DNS ${DOMAIN} mengarah ke VPS ini, lalu jalankan ulang skrip."
fi

log "Selesai"
curl -s -o /dev/null -w "HTTPS https://${DOMAIN}/api/health -> %{http_code}\n" "https://${DOMAIN}/api/health" || true
pm2 ls
[ -f /root/mbm-admin-credentials.txt ] && echo "Kredensial Super Admin awal: cat /root/mbm-admin-credentials.txt"
[ -z "${GEMINI_API_KEY:-}" ] && warn "GEMINI_API_KEY kosong: isi di ${APP_DIR}/.env lalu 'pm2 reload mbm-service --update-env' untuk mengaktifkan Scan Plat AI."
exit 0
