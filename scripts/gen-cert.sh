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
    openssl verify -CAfile "$CERTS/ca.crt" -verify_hostname "$NAME" "$CERTS/server.crt" >/dev/null 2>&1 &&
        openssl x509 -in "$CERTS/server.crt" -noout -checkend 86400 >/dev/null
}

create() (
    umask 077
    tmp="$(mktemp -d)"
    trap 'rm -rf "$tmp"' EXIT
    new_cert() {
        openssl req -x509 -newkey rsa:2048 -nodes -days 825 "$@" 2>"$tmp/log" || { cat "$tmp/log" >&2; return 1; }
    }
    new_cert -subj "/CN=$CA_NAME" -addext "keyUsage=critical,keyCertSign,cRLSign" \
        -keyout "$tmp/ca.key" -out "$tmp/ca.crt"
    new_cert -subj "/CN=$NAME" -CA "$tmp/ca.crt" -CAkey "$tmp/ca.key" \
        -addext "subjectAltName=DNS:$NAME,DNS:localhost,IP:127.0.0.1" \
        -addext "basicConstraints=critical,CA:FALSE" \
        -addext "extendedKeyUsage=serverAuth" \
        -keyout "$tmp/server.key" -out "$tmp/server.crt"
    mv -f "$tmp/ca.crt" "$tmp/server.crt" "$tmp/server.key" "$CERTS/"
)

# Firefox keeps one certificate database per profile. Chrome, Chromium and the browsers built on them share one.
trust_in_browsers() {
    if ! command -v certutil >/dev/null; then
        echo "to avoid the browser warning, install libnss3-tools or import $CERTS/ca.crt as a certificate authority"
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
