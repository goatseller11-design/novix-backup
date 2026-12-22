#!/bin/bash
set -euo pipefail
umask 077
export PATH=/opt/homebrew/bin:/usr/local/bin:/usr/bin:/bin:/usr/sbin:/sbin
unset NODE_OPTIONS SSH_ASKPASS
here=$(cd "$(dirname "$0")" && pwd -P)
stage="$HOME/Documents/Codex/2026-12-02/new-chat-5/outputs/Novix-Wisp-stage"
unit=novix-trial-20261203T212343Z-19269
host=root@fr2.switched.cloud
token=$(openssl rand -hex 16)
folder="$HOME/Library/Logs/Novix-Staging/$token"
mkdir -p "$folder"
log="$folder/result.log"
exec 3>&1 4>&2 >>"$log" 2>&1
mode=${1:-deploy}
pkg=${2:-"$here/language-session-delta.tgz"}
armed=0
options=(-F /dev/null -i "$HOME/.ssh/novix_vps" -p 21056 -o StrictHostKeyChecking=yes -o IdentitiesOnly=yes -o BatchMode=yes -o ConnectTimeout=8 -o ServerAliveInterval=15 -o ServerAliveCountMax=2 -o ForwardAgent=no)
socket="/tmp/$unit.sock"
sshstage(){ /usr/bin/ssh "${options[@]}" -S "$socket" "$host" "$@"; }
base="/var/lib/$unit-updates/$token"
remote(){ sshstage "/bin/bash '$base/remote.sh' '$1' '$token' ${2:-}"; }
verify_manifest(){
node -e 'const fs=require("node:fs");const entries=fs.readFileSync(process.argv[1],"utf8").trim().split(/\n/).map(line=>{const [digest,path]=line.split(/ +/);return [path,digest]});console.log(JSON.stringify(Object.fromEntries(entries)))' "$1" > "$folder/manifest.json"
node "$here/verify-served.mjs" "$folder/manifest.json"
}
finish(){
  rc=$?
  trap - EXIT
  if ((rc)); then
    message="Staging action stopped. Details: $log"
    if ((armed)); then
      if remote expire && remote originalmanifest > "$folder/original-manifest.txt" && verify_manifest "$folder/original-manifest.txt"; then message="Update verification failed. All three served files match the rollback checkpoint. Results: $folder/browser.jsonl"; else message="Recovery could not be confirmed. Check the staging journal and the scheduled recovery timer. Details: $log"; fi
    fi
    echo "$message" >&4
  fi
  exit "$rc"
}
trap finish EXIT
[[ $mode == rollback || $mode == deploy ]]
if [[ $mode == deploy ]]; then
  [[ -f "$pkg" && $(stat -f %z "$pkg") -le 6291456 ]]
  node --check "$stage/trial/bench-live.mjs"
  if ! (cd "$stage" && node --input-type=module -e "import {findBrowser} from './trial/browser-path.mjs';import {createRequire} from 'node:module';findBrowser(createRequire(new URL('./engine/package.json',import.meta.url))('playwright-core').chromium);"); then
    node "$stage/engine/node_modules/playwright-core/cli.js" install chromium
  fi
  cp "$pkg" "$folder/update.tgz"
  digest=$(shasum -a 256 "$folder/update.tgz" | awk '{print $1}')
  if [[ "$pkg" == "$here/language-session-delta.tgz" ]]; then [[ "$digest" == "$(cat "$here/delta.sha256")" ]]; fi
fi
cache="$HOME/Library/Caches/Novix-Staging"
mkdir -p "$cache"
if [[ -f "$cache/socket" && ! -S "$socket" ]]; then socket=$(cat "$cache/socket"); fi
if ! /usr/bin/ssh "${options[@]}" -S "$socket" -O check "$host"; then
  # Use a new private socket, never unlink another process's socket.
  # macOS limits UNIX socket paths to 104 bytes.
  socket=$(mktemp -d /tmp/novix-master.XXXXXXXX)/master
  /usr/bin/ssh "${options[@]}" -M -S "$socket" -fNT -o ExitOnForwardFailure=yes -L 127.0.0.1:19876:127.0.0.1:19876 -L 127.0.0.1:19877:127.0.0.1:19877 "$host"
  echo "$socket" > "$cache/socket"
fi
pid=$(/usr/bin/ssh "${options[@]}" -S "$socket" -O check "$host" 2>&1 | sed -nE 's/.*pid=([0-9]+).*/\1/p')
[[ $pid =~ ^[0-9]+$ ]]
for port in 19876 19877; do
  lsof -a -nP -p "$pid" -iTCP:"$port" -sTCP:LISTEN -Fn | grep -Fx "n127.0.0.1:$port" >/dev/null
done
sshstage "set -eu; umask 077; install -d -m 700 '/var/lib/$unit-updates'; mkdir -m 700 '$base'; cat > '$base/remote.sh'" < "$here/remote.sh"
if [[ $mode == rollback ]]; then
  remote rollback
  echo "The previous staging files were restored and the service answered its health check." >&3
  exit
fi
remote check
echo "Testing current deployment before modifying staging files."
NOVIX_EXISTING_STAGE=1 node "$stage/trial/bench-live.mjs" > "$folder/baseline.jsonl" || { echo "Baseline browser verification failed. No update was applied. Results: $folder/baseline.jsonl" >&4; exit 1; }
sshstage "cat > '$base/update.tgz'" < "$folder/update.tgz"
armed=1
remote apply "$digest"
remote manifest > "$folder/manifest.txt"
verify_manifest "$folder/manifest.txt"
NOVIX_EXISTING_STAGE=1 node "$stage/trial/bench-live.mjs" > "$folder/browser.jsonl"
remote commit
armed=0
echo "Staging update verified. Browser results: $folder/browser.jsonl" >&3
open http://127.0.0.1:19876/ || true
