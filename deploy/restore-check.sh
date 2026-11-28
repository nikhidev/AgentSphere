#!/usr/bin/env bash
set -euo pipefail
source="${1:?Pass a backup file}"
database="agents_restore_$(date +%s)_$$"
test -s "$source"
docker compose exec -T db createdb -U agents "$database"
trap 'docker compose exec -T db dropdb -U agents "$database"' EXIT
docker compose exec -T db pg_restore -U agents --exit-on-error -d "$database" < "$source"
docker compose exec -T db psql -U agents -d "$database" -v ON_ERROR_STOP=1 -c 'SELECT version FROM schema_migrations ORDER BY version; SELECT count(*) FROM tenants;'
