#!/usr/bin/env bash
# Pasang deploy otomatis MBM Service (sekali saja, sebagai root di VPS):
#   bash /var/www/mbm-service/deploy/setup-autodeploy.sh
# Setelah ini, setiap merge ke main akan ter-deploy otomatis dalam ±1 menit.
# Log: /var/log/mbm-autodeploy.log  · Matikan: systemctl disable --now mbm-autodeploy.timer
set -euo pipefail
APP_DIR=/var/www/mbm-service
command -v pm2 >/dev/null || { echo "pm2 tidak ditemukan di PATH"; exit 1; }
chmod +x "$APP_DIR/deploy/"*.sh

cat > /etc/systemd/system/mbm-autodeploy.service <<UNIT
[Unit]
Description=MBM Service - deploy otomatis dari GitHub main
After=network-online.target

[Service]
Type=oneshot
Environment=PATH=$PATH
Environment=HOME=/root
ExecStart=/usr/bin/env bash $APP_DIR/deploy/autodeploy.sh
TimeoutStartSec=900
UNIT

cat > /etc/systemd/system/mbm-autodeploy.timer <<UNIT
[Unit]
Description=Cek update MBM Service tiap menit

[Timer]
OnBootSec=2min
OnUnitActiveSec=1min
Unit=mbm-autodeploy.service

[Install]
WantedBy=timers.target
UNIT

touch /var/log/mbm-autodeploy.log
systemctl daemon-reload
systemctl enable --now mbm-autodeploy.timer
echo "✔ Deploy otomatis aktif. Status: systemctl list-timers mbm-autodeploy.timer"
echo "  Log: tail -f /var/log/mbm-autodeploy.log"
