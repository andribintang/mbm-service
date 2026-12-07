#!/usr/bin/env bash
# Dipanggil timer systemd tiap menit: deploy otomatis bila ada commit baru di main.
set -uo pipefail
APP_DIR=${APP_DIR:-/var/www/mbm-service}
LOG=${LOG:-/var/log/mbm-autodeploy.log}
cd "$APP_DIR" || exit 1
git fetch --quiet origin main || exit 0
LOCAL=$(git rev-parse HEAD)
REMOTE=$(git rev-parse origin/main)
[ "$LOCAL" = "$REMOTE" ] && exit 0
# Commit yang sudah pernah gagal tidak dicoba ulang tiap menit (tunggu commit berikutnya)
FAILED_FILE=${FAILED_FILE:-/var/lib/mbm-autodeploy.failed}
[ -f "$FAILED_FILE" ] && [ "$(cat "$FAILED_FILE")" = "$REMOTE" ] && exit 0
# Hanya maju (fast-forward); jika ada perubahan lokal di VPS, jangan timpa
if ! git merge-base --is-ancestor "$LOCAL" "$REMOTE"; then
  echo "$(date '+%F %T') ✖ main di VPS bercabang dari origin/main, deploy otomatis dilewati." >> "$LOG"
  exit 0
fi
{
  echo "===== $(date '+%F %T') commit baru ${REMOTE:0:7} ====="
  if bash "$APP_DIR/deploy/update.sh"; then
    rm -f "$FAILED_FILE"; echo "===== berhasil ====="
  else
    echo "$REMOTE" > "$FAILED_FILE"; echo "===== GAGAL, versi lama tetap berjalan ====="
  fi
} >> "$LOG" 2>&1
