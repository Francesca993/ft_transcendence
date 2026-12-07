#!/usr/bin/env bash
# It creates .env and the HTTPS certificate if they are missing, then builds and starts the whole stack.
# Extra arguments go to `docker compose up` (for example -d to keep it running in the background).

set -Eeuo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$ROOT"

"$ROOT/scripts/gen-env.sh"
"$ROOT/scripts/gen-cert.sh"
exec docker compose up --build "$@"
