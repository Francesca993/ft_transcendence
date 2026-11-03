#!/usr/bin/env bash
# The checks of .github/workflows/ci.yml, so the same thing can be run locally before pushing.
#   scripts/ci.sh backend | frontend | stack | registration | all

set -Eeuo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"

backend() {
    cd "$ROOT/backend"
    npm ci
    DATABASE_URL="postgresql://placeholder:placeholder@localhost:5432/placeholder" \
        npx prisma generate
    npx tsc --noEmit -p tsconfig.json
    npm run build
    npm run api:generate
    [ -z "$(git status --porcelain -- api.json)" ] || { git diff -- api.json; echo "api.json is out of date or not committed: run npm run api:generate in backend/ and commit it" >&2; exit 1; }
    npm run lint
    npm test
}

frontend() {
    cd "$ROOT/frontend"
    npm ci
    npm run build
    npm test
}

# $1 path, $2 text the response must contain
expect() {
    local body
    body="$(curl -fsk "https://localhost:$HTTPS_PORT$1")"
    grep -q "$2" <<< "$body" || { echo "FAIL $1: expected '$2', got: $body" >&2; return 1; }
}

stack() {
    cd "$ROOT"
    scripts/gen-env.sh
    # own project name and port: a stack already running for development is left alone
    export HTTPS_PORT=8443
    trap 'docker compose -p ci down -v' EXIT
    docker compose -p ci up --build --wait
    expect /api/health '"status":"ok"'
    expect / '<app-root>'
}

case "${1:-}" in
    backend|frontend|stack) "$1" ;;
    registration) bash "$ROOT/scripts/test-registration.sh" ;;
    all) for target in backend frontend stack registration; do "$0" "$target"; done ;;
    *) echo "usage: $0 backend | frontend | stack | registration | all" >&2; exit 2 ;;
esac
