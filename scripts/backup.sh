#!/usr/bin/env bash
# Saves the database and photos in one encrypted file under backups/.
# Usage: scripts/backup.sh
set -euo pipefail
cd "$(dirname "$0")/.."
source scripts/lib.sh

work=$(mktemp -d)
trap 'rm -rf "$work"' EXIT
umask 077
mkdir -p backups "$work/files"

dump_database > "$work/database.dump"
export_files "$work/files"
out="backups/family-$(date +%Y-%m-%d-%H%M%S).backup"
tar -C "$work" -cz database.dump files | encrypt > "$out.part"
mv "$out.part" "$out"

# Keep the newest 30.
ls -1t backups/family-*.backup | tail -n +31 | xargs -r rm --
echo "Saved $out"
