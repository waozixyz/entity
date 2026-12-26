#!/bin/sh
set -eu
cd "$(dirname "$0")/.."
work=$(mktemp -d "${TMPDIR:-/tmp}/entity-roots.XXXXXXXX")
trap 'rm -rf "$work"' EXIT
${CC:-cc} -std=c99 -Wall -Wextra -Werror -pedantic "$@" account/encrypted/root_history.c tests/root_history.c -lcrypto -o "$work/test"
"$work/test"
