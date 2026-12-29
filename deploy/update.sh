#!/usr/bin/env bash
# Update MBM Service di VPS: tarik kode terbaru, build, migrasi, restart.
# Jalankan: bash /var/www/mbm-service/deploy/update.sh
# Versi baru dibangun di folder terpisah (<app>-build), jadi aplikasi yang berjalan tidak tersentuh
# sampai versi baru siap. Build/migrasi gagal: tidak ada yang berubah. Versi baru tidak sehat setelah
# restart: versi sebelumnya (<app>-prev) dipasang kembali tanpa build ulang.
set -Eeuo pipefail
# Seluruh skrip dibungkus main() agar bash membacanya utuh sebelum git mengubah file ini.
main() {
  APP_DIR=${APP_DIR:-/var/www/mbm-service}
  cd "$APP_DIR"

  # Cegah dua deploy berjalan bersamaan (manual + otomatis)
  exec 9>"${LOCK_FILE:-/tmp/mbm-service-deploy.lock}"
  flock -n 9 || { echo "Deploy lain sedang berjalan, dilewati."; exit 0; }

  STAGE="$APP_DIR-build"
  OLD="$APP_DIR-prev"
  PREV=$(git rev-parse HEAD)
  git fetch --quiet origin main
  NEW=$(git rev-parse origin/main)
  git merge-base --is-ancestor "$PREV" "$NEW" || { echo "✖ main di VPS bercabang dari origin/main."; exit 1; }
  echo "→ Deploy ${PREV:0:7} → ${NEW:0:7}"

  reload() {
    pm2 reload deploy/ecosystem.config.cjs --update-env
    pm2 save
  }
  # Sehat = menjawab /api/health (maks. ~30 detik)
  healthy() {
    local i
    for i in $(seq 1 15); do
      sleep 2
      curl -fsS http://127.0.0.1:3010/api/health >/dev/null 2>&1 && return 0
    done
    return 1
  }

  # 1. Siapkan versi baru di folder terpisah; aplikasi yang berjalan tidak tersentuh
  trap 'echo "✖ Versi baru gagal disiapkan. Versi ${PREV:0:7} tetap berjalan."; exit 1' ERR
  rm -rf "$STAGE"
  git worktree prune
  git worktree add --quiet --detach "$STAGE" "$NEW"
  cd "$STAGE"
  nice -n 10 npm ci --include=dev
  nice -n 10 npm run build
  test -s dist/client/index.html && test -s dist/server.cjs
  ln -s "$APP_DIR/.env" .env
  npm run migrate:prod
  cd "$APP_DIR"

  # 2. Tukar ke versi baru (hanya memindahkan folder), lalu restart
  rollback() {
    trap - ERR
    echo "✖ Versi baru bermasalah. Kembali ke versi ${PREV:0:7}…"
    git reset --hard "$PREV"
    local d
    for d in node_modules dist; do
      if [ -d "$OLD/$d" ]; then rm -rf "./$d"; mv "$OLD/$d" "./$d"; fi
    done
    reload || true
    exit 1
  }
  rm -rf "$OLD"
  mkdir -p "$OLD"
  trap rollback ERR
  git merge --quiet --ff-only "$NEW"
  local d
  for d in node_modules dist; do
    if [ -d "./$d" ]; then mv "./$d" "$OLD/$d"; fi
    mv "$STAGE/$d" "./$d"
  done
  reload
  healthy || rollback

  trap - ERR
  git worktree remove --force "$STAGE" || true
  echo "✔ MBM Service diperbarui ke ${NEW:0:7} dan sehat."
  exit 0
}
main "$@"
