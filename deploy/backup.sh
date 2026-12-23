#!/usr/bin/env bash
# Daily backup, then a copy to another place when BACKUP_REMOTE is set in backend/.env.
# BACKUP_REMOTE is an rclone path, e.g. offsite:iti. Use an rclone "crypt" remote: the backup holds personal data.
# Copies are only added there, never deleted, so a mistake on this server cannot empty them.
set -euo pipefail
cd "$(dirname "$0")/../backend"
npm run -s backup
setting() { sed -n "s/^$1=//p" .env | tail -1 | sed 's/[[:space:]]*#.*$//; s/[[:space:]]*$//'; }
remote=$(setting BACKUP_REMOTE)
dir=$(setting BACKUP_DIR)
if [ -z "$remote" ]; then
  echo "WARNING: BACKUP_REMOTE is not set; this backup exists only on this server."
  exit 0
fi
rclone copy "${dir:-./backups}" "$remote" --exclude '*.part'
echo "Copied to $remote"
