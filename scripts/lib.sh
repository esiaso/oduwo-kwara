# Shared by backup.sh and restore.sh. Uses the Docker database when it is
# running, and otherwise the one in MIGRATE_DATABASE_URL.
set -a
[ -f .env ] && source .env
set +a
: "${BACKUP_PASSWORD:?Set BACKUP_PASSWORD in .env. Keep a copy away from this computer}"

encrypt() { openssl enc -aes-256-cbc -pbkdf2 -iter 600000 -salt -pass env:BACKUP_PASSWORD; }
decrypt() { openssl enc -d -aes-256-cbc -pbkdf2 -iter 600000 -pass env:BACKUP_PASSWORD; }

if command -v docker > /dev/null && [ -n "$(docker compose ps -q --status running db 2> /dev/null)" ]; then
  in_db() { docker compose exec -T db "$@" -U family_owner -d family; }
  dump_database() { in_db pg_dump --format=custom; }
  restore_database() { in_db pg_restore --clean --if-exists --single-transaction --exit-on-error; }
  export_files() { docker compose exec -T api tar -C /data/files -c . | tar -C "$1" -x; }
  import_files() {
    tar -C "$1" -c . | docker compose exec -T api sh -c 'find /data/files -mindepth 1 -delete && tar -C /data/files -x'
  }
else
  : "${MIGRATE_DATABASE_URL:?Set MIGRATE_DATABASE_URL in .env}"
  storage="${STORAGE_DIR:-./data/files}"
  dump_database() { pg_dump --format=custom "$MIGRATE_DATABASE_URL"; }
  restore_database() { pg_restore --clean --if-exists --single-transaction --exit-on-error -d "$MIGRATE_DATABASE_URL"; }
  export_files() { [ ! -d "$storage" ] || cp -R "$storage/." "$1/"; }
  import_files() {
    mkdir -p "$storage"
    find "$storage" -mindepth 1 -delete
    cp -R "$1/." "$storage/"
  }
fi
