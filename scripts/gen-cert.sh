#!/usr/bin/env bash
# Creates certs/server.crt signed by a local certificate authority and adds that authority to the browsers.
# The authority's key is deleted right after signing, so trusting it vouches for this certificate and nothing else.

set -Eeuo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
CERTS="$ROOT/certs"
CA_NAME="ft_transcendence local CA"
NAME="$(sed -n 's/^SERVER_NAME=//p' "$ROOT/.env")"
NAME="${NAME:-localhost}"

still_good() {
    openssl verify -CAfile "$CERTS/ca.crt" "$CERTS/server.crt" >/dev/null 2>&1 &&
        openssl x509 -in "$CERTS/server.crt" -noout -checkend 86400 >/dev/null &&
        openssl x509 -in "$CERTS/server.crt" -noout -text | tr ', ' '\n\n' | grep -xF "DNS:$NAME" >/dev/null
}

create() (
    umask 077
    tmp="$(mktemp -d)"
    trap 'rm -rf "$tmp"' EXIT

    quietly() {
        "$@" 2>"$tmp/log" || { cat "$tmp/log" >&2; return 1; }
    }
    # new_cert <file name> <common name> <extensions> <signing options...>
    new_cert() {
        local file="$tmp/$1" subject="$2" extensions="$3"
        shift 3
        printf '%s\n' "$extensions" >"$file.ext"
        quietly openssl req -new -newkey rsa:2048 -nodes -subj "/CN=$subject" -keyout "$file.key" -out "$file.csr"
        quietly openssl x509 -req -sha256 -days 825 -set_serial "0x$(openssl rand -hex 16)" \
            -in "$file.csr" -extfile "$file.ext" -out "$file.crt" "$@"
    }

    new_cert ca "$CA_NAME" "basicConstraints=critical,CA:TRUE
keyUsage=critical,keyCertSign,cRLSign
subjectKeyIdentifier=hash" -signkey "$tmp/ca.key"
    new_cert server "$NAME" "subjectAltName=DNS:$NAME,DNS:localhost,IP:127.0.0.1
basicConstraints=critical,CA:FALSE
extendedKeyUsage=serverAuth
authorityKeyIdentifier=keyid" -CA "$tmp/ca.crt" -CAkey "$tmp/ca.key"

    mv -f "$tmp/ca.crt" "$tmp/server.crt" "$tmp/server.key" "$CERTS/"
)

# Firefox keeps one certificate database per profile. Chrome, Chromium and the browsers built on them share one.
trust_in_browsers() {
    if ! command -v certutil >/dev/null; then
        echo "to avoid the browser warning, import $CERTS/ca.crt as a trusted authority, or install certutil (libnss3-tools) and start again"
        return
    fi
    local db profile shared="$HOME/.pki/nssdb"
    # Chromium reads the newer location only while the older one does not exist.
    if [ ! -e "$shared" ] && [ ! -e "$HOME/.local/share/pki/nssdb" ]; then
        mkdir -p "$shared"
        certutil -N -d "sql:$shared" --empty-password
    fi
    for db in "$shared"/cert9.db "$HOME"/.local/share/pki/nssdb/cert9.db "$HOME"/snap/chromium/current/.pki/nssdb/cert9.db \
        "$HOME"/.mozilla/firefox/*/cert9.db "$HOME"/snap/firefox/common/.mozilla/firefox/*/cert9.db; do
        [ -f "$db" ] || continue
        profile="sql:${db%/cert9.db}"
        while certutil -D -d "$profile" -n "$CA_NAME" >/dev/null 2>&1; do :; done
        certutil -A -d "$profile" -n "$CA_NAME" -t "C,," -i "$CERTS/ca.crt"
    done
    echo "the local certificate is trusted by the browsers of this user (restart a browser that is already open)"
}

mkdir -p "$CERTS"
if ! still_good; then
    create
    echo "created the certificate for $NAME (a running gateway needs: docker compose restart gateway)"
fi
trust_in_browsers
