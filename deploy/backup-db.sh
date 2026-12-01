#!/usr/bin/env bash
# Backup harian database MBM Service (simpan 14 hari).
# Pasang di cron root:  0 2 * * * bash /var/www/mbm-service/deploy/backup-db.sh
set -euo pipefail
DIR=/var/backups/mbm-service
mkdir -p "$DIR"
set -a; source /var/www/mbm-service/.env; set +a
mysqldump -h "$DB_HOST" -u "$DB_USER" -p"$DB_PASSWORD" --single-transaction --routines "$DB_NAME" | gzip > "$DIR/mbm_$(date +%F_%H%M).sql.gz"
find "$DIR" -name 'mbm_*.sql.gz' -mtime +14 -delete
