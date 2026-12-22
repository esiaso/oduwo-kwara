#!/usr/bin/env bash
# Replaces the database and photos with a backup.
# Usage: scripts/restore.sh backups/family-....backup
set -euo pipefail
file=$(realpath "${1:?Give the backup file to restore}")
cd "$(dirname "$0")/.."
source scripts/lib.sh

work=$(mktemp -d)
trap 'rm -rf "$work"' EXIT
umask 077
# Opened and checked in full before anything is replaced.
decrypt < "$file" | tar -C "$work" -xz || { echo "Could not open the backup. Is BACKUP_PASSWORD the one it was made with?" >&2; exit 1; }

echo "This replaces EVERYTHING in the current system with $(basename "$file")."
read -r -p 'Type "restore" to continue: ' answer
[ "$answer" = restore ] || { echo "Nothing was changed."; exit 1; }

restore_database < "$work/database.dump"
import_files "$work/files"
echo "Restored. Restart the API, then sign in and check a few records."
