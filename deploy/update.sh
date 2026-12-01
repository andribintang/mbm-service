#!/usr/bin/env bash
# Update MBM Service di VPS: tarik kode terbaru, build, migrasi, restart.
# Jalankan: bash /var/www/mbm-service/deploy/update.sh
set -euo pipefail
cd /var/www/mbm-service
git pull --ff-only
npm ci --include=dev
npm run build
npm run migrate:prod
pm2 reload deploy/ecosystem.config.cjs --update-env
pm2 save
echo "✔ MBM Service diperbarui. Cek: curl -s http://127.0.0.1:3010/api/health"
