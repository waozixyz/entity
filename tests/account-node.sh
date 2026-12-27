#!/bin/sh
# Runs account-node.test.ts against two disposable Mesh nodes in a private
# network namespace: 127.0.0.1:8930 with passwords on, :8931 with them off.
# Only loopback exists, so no live node is reachable. Synthetic data only.
# Usage (from waozi/entity): tests/account-node.sh /path/to/mesh
# ZIRAN names the ziran command (default ../../ziran/ziran/ziran).
set -eu
mesh=$(realpath "$1")
ziran=${ZIRAN:-../../ziran/ziran/ziran}
entity=$(CDPATH= cd -- "$(dirname "$0")/.." && pwd)
work=$(mktemp -d "${TMPDIR:-/tmp}/entity-account-node.XXXXXX")
trap 'rm -rf "$work"' EXIT INT TERM
unshare -rn sh -c '
  set -eu
  mesh=$1 entity=$2 work=$3 ziran=$4
  ip link set lo up
  node() {
    mkdir -p "$work/$1"
    env -i PATH=/usr/bin:/bin HOME="$work/$1" \
      MESH_ADDR=127.0.0.1:$2 MESH_BASE_URL=http://127.0.0.1:$2 \
      MESH_DB="$work/$1/mesh.db" MESH_LAN_DISCOVERY=0 \
      MESH_NODE_IDENTITY_KEY_FILE="$work/$1/node.key" MESH_LAN_ONLY=1 \
      MESH_LAN_NETWORKS=127.0.0.1/8 MESH_NODE_SYNC_INTERVAL_SECONDS=0 \
      NO_PROXY="*" no_proxy="*" MESH_ACCOUNT_PASSWORDS=$3 \
      MESH_TOKEN_SECRET_HEX="$(od -An -tx1 -N32 /dev/urandom | tr -d " \n")" \
      "$mesh" > "$work/$1/log" 2>&1 &
    echo $! > "$work/$1/pid"
  }
  node current 8930 1
  node old 8931 0
  stop() { kill "$(cat "$work/current/pid")" "$(cat "$work/old/pid")" 2>/dev/null || true; }
  trap stop EXIT
  for port in 8930 8931; do
    tries=0
    until curl -sf "http://127.0.0.1:$port/api/v1/node" > /dev/null; do
      tries=$((tries + 1))
      if [ "$tries" -gt 100 ]; then
        echo "node on $port did not start" >&2
        tail -n 20 "$work/current/log" "$work/old/log" >&2
        exit 1
      fi
      sleep 0.1
    done
  done
  cd "$entity"
  # The cache stays with the checkout; local library paths come from the
  # caller environment so nothing machine-specific is written here.
  ../../ziran/ziran/tools/private-app --same-network env \
    XDG_CACHE_HOME="$entity/build/test-cache" \
    PKG_CONFIG_PATH="${PKG_CONFIG_PATH:-}" \
    LD_LIBRARY_PATH="${LD_LIBRARY_PATH:-}" \
    SQLITE_HOME="${SQLITE_HOME:-}" \
    "$ziran" run account-node.test.ts
' sh "$mesh" "$entity" "$work" "$ziran"
