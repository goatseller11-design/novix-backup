#!/bin/bash
set -euo pipefail
umask 077
cd "$(dirname "$0")/.."
bundle=../Novix-Relay-Update/Novix-Staging-Deploy.app/Contents/Resources
pkg="$bundle/language-session-delta.tgz"
digest=$(cat "$bundle/delta.sha256")
[[ "$digest" =~ ^[a-f0-9]{64}$ && $(shasum -a 256 "$pkg" | awk '{print $1}') == "$digest" ]]
socket=/tmp/novix-trial-20261203T212343Z-19269.sock
sshcmd=(ssh -F /dev/null -S "$socket" -o ProxyCommand=false -o BatchMode=yes -p 21056)
host=root@fr2.switched.cloud
remote(){ "${sshcmd[@]}" "$host" "$@"; }
"${sshcmd[@]}" -O check "$host"
dir=$(remote 'mktemp -d /opt/novix-ab.XXXXXXXX')
[[ "$dir" =~ ^/opt/novix-ab\.[a-zA-Z0-9]{8}$ ]]
remote "cat > '$dir/update.tgz'" < "$pkg"
remote "/bin/bash -se -- '$dir' '$digest'" <<'REMOTE'
set -euo pipefail
dir=$1
stage=/opt/novix-trial-20261203T212343Z-19269
unit=novix-ab-${dir##*.}
cd "$dir"
echo "$2  update.tgz" | sha256sum -c -
[[ -z "$(ss -Hltn '( sport = :19986 or sport = :19987 )')" ]]
files=(engine/adapter.mjs engine/session-client.js public/index.html public/novix.js)
mkdir payload
opts=()
for f in "${files[@]}"; do
  [[ "$(realpath "$stage/$f")" == "$stage/$f" && -f "$stage/$f" ]]
  mkdir -p "payload/${f%/*}"
  tar -xOzf update.tgz "$f" > "payload/$f"
  chmod 644 "payload/$f"
  opts+=(--property="BindReadOnlyPaths=$dir/payload/$f:$stage/$f")
done
systemd-run --quiet --unit="$unit" --property=User=novix --property=NoNewPrivileges=yes --property=ProtectSystem=strict --property=ProtectHome=yes --property=PrivateTmp=yes --property=MemoryMax=512M --property=CPUQuota=50% --property=RuntimeMaxSec=1h --property=WorkingDirectory="$stage" "${opts[@]}" --setenv=NOVIX_PRIVATE_INGRESS=1 --setenv=NOVIX_SHELL_PORT=19986 --setenv=NOVIX_CONTENT_PORT=19987 "$(command -v node)" "$stage/server.mjs"
for i in {1..40}; do curl --noproxy '*' -fsS --max-time 1 http://127.0.0.1:19986/ >/dev/null 2>&1 && break; sleep .5; done
pid=$(systemctl show "$unit" -p MainPID --value)
[[ "$pid" =~ ^[1-9][0-9]*$ ]]
for f in "${files[@]}"; do cmp "payload/$f" "/proc/$pid/root$stage/$f"; done
curl --noproxy '*' -fsS --max-time 2 http://127.0.0.1:19986/ >/dev/null
REMOTE
forward=(-L 127.0.0.1:19986:127.0.0.1:19986 -L 127.0.0.1:19987:127.0.0.1:19987)
"${sshcmd[@]}" -O forward "${forward[@]}" "$host"
trap '"${sshcmd[@]}" -O cancel "${forward[@]}" "$host" || true' EXIT
out=$(mktemp -d "${TMPDIR:-/tmp}/novix-ab-results.XXXXXXXX")
echo "Comparison results: $out"
for arm in candidate original; do
  status=0
  NOVIX_EXISTING_STAGE=1 NOVIX_BENCH_ARM="$arm" node trial/bench-live.mjs > "$out/$arm.jsonl" 2>"$out/$arm.stderr" || status=$?
  echo "$status" > "$out/$arm.status"
done
[[ $(cat "$out/candidate.status") == 0 ]]
