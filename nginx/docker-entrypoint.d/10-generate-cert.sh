#!/bin/sh
# scripts/start.sh provides the certificate in the mounted certs/ folder. A stack started without it
# gets a self-signed one, so that it still serves HTTPS.
set -eu

CERT_DIR=/etc/nginx/certs
NAME="${SERVER_NAME:-localhost}"

[ -f "$CERT_DIR/server.crt" ] && [ -f "$CERT_DIR/server.key" ] && exit 0

mkdir -p "$CERT_DIR"
openssl req -x509 -newkey rsa:2048 -nodes -days 365 \
    -keyout "$CERT_DIR/server.key" -out "$CERT_DIR/server.crt" \
    -subj "/CN=$NAME" \
    -addext "subjectAltName=DNS:$NAME,DNS:localhost,IP:127.0.0.1" 2>/dev/null
chmod 600 "$CERT_DIR/server.key"
echo "10-generate-cert.sh: generated self-signed certificate for $NAME"
