#!/bin/sh
# Runs once, when the database container is first created.
# family_owner owns the tables; family_app is what the API uses.
set -eu
psql -v ON_ERROR_STOP=1 --username "$POSTGRES_USER" --dbname "$POSTGRES_DB" \
  -v app_password="$DB_APP_PASSWORD" <<'SQL'
CREATE ROLE family_app LOGIN PASSWORD :'app_password';
SQL
