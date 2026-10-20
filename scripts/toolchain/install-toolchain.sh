#!/usr/bin/env bash
# Installs the toolchain at the exact versions in toolchain.versions (Ubuntu).
#   install-toolchain.sh           install / fix
#   install-toolchain.sh --check   verify only, exit 1 on any difference
# typescript and prisma are not installed globally, --check only looks at
# the package.json files in backend/ and frontend/.

set -Eeo pipefail

HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
ROOT="$(cd "$HERE/../.." && pwd)"
. "$HERE/toolchain.versions"
NVM_DIR="${NVM_DIR:-$HOME/.nvm}"
PROBLEMS=0

case "$1" in ""|--check) ;; *) echo "usage: $0 [--check]" >&2; exit 2 ;; esac
[ "$EUID" -ne 0 ] || { echo "don't run this as root" >&2; exit 1; }

say()      { printf '\n-- %s\n' "$*"; }
have()     { command -v "$1" >/dev/null 2>&1; }
ver()      { "$@" 2>/dev/null || echo -; }
load_nvm() { [ ! -s "$NVM_DIR/nvm.sh" ] || . "$NVM_DIR/nvm.sh"; }

# missing = '-'
global_version() {
    npm ls -g --depth=0 --json 2>/dev/null \
        | node -pe 'JSON.parse(require("fs").readFileSync(0)).dependencies?.[process.argv[1]]?.version ?? "-"' "$1" \
        || echo -
}

# version in package.json
declared() {
    node -pe 'const p = require(process.argv[1]), n = process.argv[2]; p.dependencies?.[n] ?? p.devDependencies?.[n] ?? "-"' "$1" "$2"
}

check() {
    local name=$1 got=$2 want=$3 mode=$4 ok=0
    if [ "$mode" = min ]; then
        [ "${got%%.*}" -ge "$want" ] 2>/dev/null && ok=1
    else
        [ "$got" = "$want" ] && ok=1
    fi
    if [ "$ok" = 1 ]; then
        printf '  ok    %-22s %s\n' "$name" "$got"
    else
        printf '  DIFF  %-22s have %s, want %s%s\n' "$name" "$got" "${mode:+>= }" "$want"
        PROBLEMS=$((PROBLEMS + 1))
    fi
}

install_base() {
    say "base packages"
    sudo apt-get update
    sudo apt-get install -y curl git ca-certificates gnupg build-essential
}

install_node() {
    say "node $NODE_VERSION, npm $NPM_VERSION"
    [ -s "$NVM_DIR/nvm.sh" ] || curl -fsSL https://raw.githubusercontent.com/nvm-sh/nvm/v0.40.3/install.sh | bash
    load_nvm
    nvm install "$NODE_VERSION"
    nvm alias default "$NODE_VERSION" >/dev/null
    nvm use "$NODE_VERSION" >/dev/null
    [ "$(npm -v)" = "$NPM_VERSION" ] || npm install -g "npm@$NPM_VERSION"
    npm install -g "@nestjs/cli@$NEST_CLI_VERSION" "@angular/cli@$ANGULAR_CLI_VERSION"
}

install_docker() {
    say "docker"
    if have docker && docker compose version >/dev/null 2>&1; then
        echo "already there: $(docker --version)"
        return
    fi
    local codename
    codename="$(. /etc/os-release && echo "${UBUNTU_CODENAME:-$VERSION_CODENAME}")"
    sudo install -m 0755 -d /etc/apt/keyrings
    sudo curl -fsSL https://download.docker.com/linux/ubuntu/gpg -o /etc/apt/keyrings/docker.asc
    sudo chmod a+r /etc/apt/keyrings/docker.asc
    echo "deb [arch=$(dpkg --print-architecture) signed-by=/etc/apt/keyrings/docker.asc] https://download.docker.com/linux/ubuntu $codename stable" \
        | sudo tee /etc/apt/sources.list.d/docker.list >/dev/null
    sudo apt-get update
    sudo apt-get install -y docker-ce docker-ce-cli containerd.io docker-buildx-plugin docker-compose-plugin
    sudo systemctl enable --now docker
    sudo usermod -aG docker "$USER"
    echo "log out and in again to use docker without sudo"
}

verify() {
    say "checking against toolchain.versions"
    load_nvm
    check node "$(ver node -v | tr -d v)" "$NODE_VERSION"
    check npm "$(ver npm -v)" "$NPM_VERSION"
    check @nestjs/cli "$(global_version @nestjs/cli)" "$NEST_CLI_VERSION"
    check @angular/cli "$(global_version @angular/cli)" "$ANGULAR_CLI_VERSION"
    check docker "$(ver docker --version | sed 's/Docker version \([^,]*\),.*/\1/')" "$DOCKER_MIN_MAJOR" min
    check "docker compose" "$(ver docker compose version --short)" "$COMPOSE_MIN_MAJOR" min

    local dir pin got
    for dir in backend frontend; do
        [ -f "$ROOT/$dir/package.json" ] || continue
        for pin in typescript:$TYPESCRIPT_VERSION prisma:$PRISMA_VERSION; do
            got="$(declared "$ROOT/$dir/package.json" "${pin%%:*}")"
            [ "$got" = - ] || check "$dir/${pin%%:*}" "$got" "${pin#*:}"
        done
    done
}

if [ "$1" != --check ]; then
    install_base
    install_node
    install_docker
fi
verify
[ "$PROBLEMS" -eq 0 ] || { echo; echo "$PROBLEMS difference(s) from toolchain.versions"; exit 1; }
