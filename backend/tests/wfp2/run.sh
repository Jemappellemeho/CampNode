#!/bin/sh
# One private, disposable PostgreSQL instance per test run, including parallel runs.
set -eu
cd "$(dirname "$0")/../.."
password=$(node -p "require('crypto').randomBytes(24).toString('hex')")
container=$(docker run --detach --rm --tmpfs /var/lib/postgresql/data \
  -p 127.0.0.1::5432 -e POSTGRES_DB=wfp2_baseline -e POSTGRES_PASSWORD="$password" \
  pgvector/pgvector:pg16)
trap 'docker rm -f "$container" >/dev/null' EXIT
trap 'exit 1' INT TERM HUP

attempt=0
until docker exec "$container" pg_isready -q -h 127.0.0.1 -U postgres -d wfp2_baseline; do
  attempt=$((attempt + 1))
  if [ "$attempt" -ge 60 ]; then echo "Test-PostgreSQL startet nicht." >&2; exit 1; fi
  sleep 1
done
port=$(docker port "$container" 5432/tcp | cut -d: -f2)
export WFP2_TEST_PORT="$port" WFP2_TEST_PASSWORD="$password" TZ=UTC NODE_ENV=test
export DATABASE_URL="postgresql://postgres:$password@127.0.0.1:$port/wfp2_baseline"
export DIRECT_URL="$DATABASE_URL"
case "${1:-baseline}" in
  baseline)
    docker exec "$container" psql -v ON_ERROR_STOP=1 -U postgres -d wfp2_baseline \
      -c 'CREATE EXTENSION vector' >/dev/null
    node_modules/.bin/prisma db push --schema prisma/schema.prisma
    ;;
  migration|revisions|attempts|activity|activity-client)
    docker exec "$container" createdb -U postgres wfp2_upgrade
    node_modules/.bin/prisma generate --schema prisma/schema.prisma
    node --test tests/wfp2/migration.test.js
    ;;
  *)
    echo "Expected baseline, migration, revisions, attempts, activity or activity-client" >&2
    exit 2
    ;;
esac
# Vite/Tailwind resolve the application config relative to the client directory.
cd ../client
node --test ../backend/tests/wfp2/baseline.test.js
if [ "${1:-}" = revisions ] || [ "${1:-}" = attempts ] || [ "${1:-}" = activity ] || [ "${1:-}" = activity-client ]; then
  node --test ../backend/tests/wfp2/quiz-revisions.test.js
fi
if [ "${1:-}" = attempts ] || [ "${1:-}" = activity ] || [ "${1:-}" = activity-client ]; then
  node --test ../backend/tests/wfp2/quiz-attempts.test.js
fi
if [ "${1:-}" = activity ] || [ "${1:-}" = activity-client ]; then
  node --test ../backend/tests/wfp2/activity.test.js
fi
if [ "${1:-}" = activity-client ]; then
  node --test ../backend/tests/wfp2/activity-client.test.js
fi
