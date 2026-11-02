#!/usr/bin/env bash
# Isolated PostgreSQL and HTTP tests; development containers and data are untouched.
set -Eeuo pipefail
ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$ROOT"
TEST_PROJECT="registration-test-$$"
cleanup() {
    docker compose -f compose.test.yaml -p "$TEST_PROJECT" down --volumes
}
trap cleanup EXIT
docker compose -f compose.test.yaml -p "$TEST_PROJECT" up --build --abort-on-container-exit --exit-code-from tests
