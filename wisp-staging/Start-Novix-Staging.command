#!/bin/zsh
set -eu
cd "${0:A:h}"
export PATH="/opt/homebrew/bin:/usr/local/bin:$PATH"
unset NOVIX_HTTPS_SHELL NOVIX_CONTENT_DOMAIN
export NOVIX_SHELL_PORT=18976 NOVIX_CONTENT_PORT=18977 NOVIX_PRIVATE_INGRESS=1
node -e 'if (+process.versions.node.split(".")[0]<24) throw Error("Node 24 or newer required")'
[[ -d node_modules/ws ]] || npm ci
[[ -d engine/node_modules/@mercuryworkshop/wisp-js ]] || npm --prefix engine ci
node server.mjs &
pid=$!
trap 'kill $pid 2>/dev/null || true' EXIT
for attempt in {1..80}; do
  kill -0 $pid || { wait $pid; exit 1; }
  if curl --noproxy '*' -fsS http://127.0.0.1:18976/ >/dev/null 2>&1; then
    open http://127.0.0.1:18976/
    wait $pid
    exit
  fi
  sleep .25
done
echo 'Staging did not become ready.' >&2
exit 1
