#!/bin/sh
# Database backup (custom format, compressed) and object-storage copy for local-disk installs.
# Usage: DATABASE_URL=... sh scripts/backup.sh [backup-dir]
# Restore: pg_restore --clean --if-exists --no-owner -d "$DATABASE_URL" backups/voilamark-<stamp>.dump
#          (restore into an EMPTY or new database first, check it, then switch over)
set -eu
DIR="${1:-./backups}"
STAMP="$(date +%Y%m%d-%H%M%S)"
mkdir -p "$DIR"
: "${DATABASE_URL:?DATABASE_URL is required}"
pg_dump --format=custom --no-owner --file="$DIR/voilamark-$STAMP.dump" "$DATABASE_URL"
if [ -d "${VOILA_STORAGE_DIR:-./storage/files}" ]; then
  tar -czf "$DIR/voilamark-files-$STAMP.tar.gz" -C "$(dirname "${VOILA_STORAGE_DIR:-./storage/files}")" "$(basename "${VOILA_STORAGE_DIR:-./storage/files}")"
fi
# keep the last 14 backups of each kind
ls -1t "$DIR"/voilamark-*.dump 2>/dev/null | tail -n +15 | xargs -r rm -f
ls -1t "$DIR"/voilamark-files-*.tar.gz 2>/dev/null | tail -n +15 | xargs -r rm -f
echo "Backup written to $DIR (stamp $STAMP)"
