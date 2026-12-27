#!/bin/sh
# Runs tests/device-key-native.ts against a throwaway Secret Service: a private
# D-Bus session and a new keyring in a temporary data folder. The owner's
# keyring, D-Bus session and network are never used.
set -eu
entity=$(CDPATH= cd -- "$(dirname "$0")/.." && pwd)
work=$(mktemp -d "${TMPDIR:-/tmp}/entity-device-key.XXXXXX")
# Unix socket paths are short, so the runtime folder needs a short path.
run=$(mktemp -d /tmp/edk.XXXXXX)
trap 'rm -rf "$work" "$run"' EXIT INT TERM
mkdir -p "$work/data" "$work/home"
chmod 700 "$run"
unset DISPLAY WAYLAND_DISPLAY XAUTHORITY DBUS_SESSION_BUS_ADDRESS GNOME_KEYRING_CONTROL SSH_AUTH_SOCK
export XDG_RUNTIME_DIR="$run" XDG_DATA_HOME="$work/data"
cd "$entity"
dbus-run-session -- sh -c '
  # Replace any activated daemon with one that has a fresh, unlocked keyring.
  eval "$(printf "test-only\n" | HOME="$1" gnome-keyring-daemon --replace \
    --daemonize --unlock --components=secrets 2> "$1/keyring.log")"
  export GNOME_KEYRING_CONTROL
  ../../ziran/ziran/tools/refuse-user-data ../../ziran/ziran/ziran run tests/device-key-native.ts
  status=$?
  kill "$GNOME_KEYRING_PID" 2>/dev/null || true
  exit $status
' sh "$work/home"
