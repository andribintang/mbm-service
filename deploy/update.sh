#!/usr/bin/env bash
# Update MBM Service di VPS: tarik kode terbaru, build, migrasi, restart.
# Jalankan: bash /var/www/mbm-service/deploy/update.sh
# Jika build/migrasi gagal, kode dikembalikan ke versi sebelumnya dan dibangun ulang
# sehingga aplikasi tetap berjalan.
set -Eeuo pipefail
# Seluruh skrip dibungkus main() agar bash membacanya utuh sebelum git mengubah file ini.
main() {
  APP_DIR=${APP_DIR:-/var/www/mbm-service}
  cd "$APP_DIR"

  # Cegah dua deploy berjalan bersamaan (manual + otomatis)
  exec 9>"${LOCK_FILE:-/tmp/mbm-service-deploy.lock}"
  flock -n 9 || { echo "Deploy lain sedang berjalan, dilewati."; exit 0; }

  PREV=$(git rev-parse HEAD)

  build_and_reload() {
    npm ci --include=dev
    npm run build
    npm run migrate:prod
    pm2 reload deploy/ecosystem.config.cjs --update-env
    pm2 save
  }

  rollback() {
    echo "✖ Deploy gagal. Kembali ke versi ${PREV:0:7}…"
    git reset --hard "$PREV"
    npm ci --include=dev && npm run build && pm2 reload deploy/ecosystem.config.cjs --update-env || true
    exit 1
  }

  git fetch --quiet origin main
  git merge --ff-only origin/main
  NEW=$(git rev-parse HEAD)
  echo "→ Deploy ${PREV:0:7} → ${NEW:0:7}"

  trap rollback ERR
  build_and_reload

  # Cek kesehatan setelah restart (maks. ~30 detik)
  for i in $(seq 1 15); do
    if curl -fsS http://127.0.0.1:3010/api/health >/dev/null 2>&1; then
      trap - ERR
      echo "✔ MBM Service diperbarui ke ${NEW:0:7} dan sehat."
      exit 0
    fi
    sleep 2
  done
  echo "✖ Health check gagal setelah deploy."
  false
}
main "$@"
