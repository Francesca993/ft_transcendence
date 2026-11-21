#!/usr/bin/env bash
# Creates .env from .env.example, filling every empty *_PASSWORD / *_SECRET
# with a random value. Never overwrites an existing .env.

set -Eeuo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
EXAMPLE="$ROOT/.env.example"
ENV_FILE="$ROOT/.env"

[ -f "$EXAMPLE" ] || { echo ".env.example not found" >&2; exit 1; }
[ ! -e "$ENV_FILE" ] || { echo ".env already exists, leaving it untouched"; exit 0; }
command -v openssl >/dev/null || { echo "openssl is required to generate the secrets" >&2; exit 1; }

umask 077
while IFS= read -r line; do
    case "$line" in
        *_PASSWORD=|*_SECRET=) printf "%s%s\n" "$line" "$(openssl rand -hex 32)" ;;
        *)                     printf "%s\n" "$line" ;;
    esac
done < "$EXAMPLE" > "$ENV_FILE"

echo "created $ENV_FILE"
