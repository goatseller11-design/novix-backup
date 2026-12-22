#!/bin/sh
set -eu
cd "$(dirname "$0")/.."
[ "$(id -u)" -ne 0 ] || { echo 'Use the staging service account.' >&2; exit 1; }
unset NOVIX_HTTPS_SHELL NOVIX_CONTENT_DOMAIN
export NOVIX_PRIVATE_INGRESS=1 NOVIX_SHELL_PORT=19876 NOVIX_CONTENT_PORT=19877
exec node server.mjs
