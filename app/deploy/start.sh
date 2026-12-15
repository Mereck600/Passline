#!/bin/sh
# Restore the database from object storage on a fresh volume, then run the app under
# Litestream so every WAL change is replicated continuously.
set -e
if [ -n "$LITESTREAM_BUCKET" ]; then
  litestream restore -if-db-not-exists -if-replica-exists "$DATABASE_FILE"
  exec litestream replicate -exec "node dist/server.js"
fi
exec node dist/server.js
