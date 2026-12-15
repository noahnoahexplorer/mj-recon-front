#!/bin/sh
# Daily database backup for MJ Desk (installed as /etc/cron.d/mj-desk-backup). Keeps 14 days.
# The dump holds patient data: the folder is root-only.
set -eu
DIR=/opt/mj-desk/backups
mkdir -p "$DIR" && chmod 700 "$DIR"
STAMP=$(date +%Y%m%d-%H%M)
docker exec supabase-db pg_dump -U supabase_admin -d postgres --schema=public --schema=auth --no-owner \
  | gzip > "$DIR/mjdesk-$STAMP.sql.gz.part"
mv "$DIR/mjdesk-$STAMP.sql.gz.part" "$DIR/mjdesk-$STAMP.sql.gz"
chmod 600 "$DIR/mjdesk-$STAMP.sql.gz"
find "$DIR" -name 'mjdesk-*.sql.gz' -mtime +14 -delete
