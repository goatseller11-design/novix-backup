#!/bin/bash
set -euo pipefail
cd "$(dirname "$0")/.."
export PATH="/opt/homebrew/bin:/usr/local/bin:$PATH"
id="novix-trial-$(date -u +%Y%m%dT%H%M%SZ)-$$"
host=root@fr2.switched.cloud
sshargs=(-i "$HOME/.ssh/novix_vps" -p 21056 -o BatchMode=yes -o IdentitiesOnly=yes -o StrictHostKeyChecking=yes -o ConnectTimeout=8)
remote="/opt/$id"
results="$PWD/rollback/$id"
mkdir -m 700 -p "$results"
ssh "${sshargs[@]}" "$host" 'set -eu; id novix >/dev/null; command -v systemd-run >/dev/null; command -v npm >/dev/null; node -e "process.exit(Number(process.versions.node.split(\".\")[0])>=24?0:1)"; test "$(df -Pk /opt | awk '\''END{print $4}'\'')" -gt 2097152; test -z "$(ss -Hltn '\''( sport = :19876 or sport = :19877 )'\'')"' 
# Prefer an existing browser. Provision the pinned free Chromium only if discovery fails.
if ! node --input-type=module -e "import {findBrowser} from './trial/browser-path.mjs'; import {createRequire} from 'node:module';const r=createRequire(new URL('./engine/package.json',import.meta.url));console.log(findBrowser(r('playwright-core').chromium))"; then
  node engine/node_modules/playwright-core/cli.js install chromium
fi
archive="$results/release.tgz"
COPYFILE_DISABLE=1 tar -czf "$archive" --exclude=node_modules --exclude='.DS_Store' server.mjs package.json package-lock.json public runtime games reference engine trial
sha=$(shasum -a 256 "$archive" | awk '{print $1}')
echo "$sha  release.tgz" > "$results/SHA256SUMS"
cat > "$results/rollback.command" <<END
#!/bin/bash
ssh -i "\$HOME/.ssh/novix_vps" -p 21056 -o BatchMode=yes -o StrictHostKeyChecking=yes $host systemctl stop $id.service
END
chmod 700 "$results/rollback.command"
echo "Release checkpoint and results: $results"
ssh "${sshargs[@]}" "$host" "set -eu; mkdir -m 755 '$remote'; cat > '$remote/release.tgz'; cd '$remote'; echo '$sha  release.tgz' | sha256sum -c -; tar --no-same-owner -xzf release.tgz" < "$archive"
ssh "${sshargs[@]}" "$host" bash -s -- "$id" <<'REMOTE'
set -euo pipefail
id=$1
cd "/opt/$id"
# Install lockfile dependencies as the existing service user inside this release only.
mkdir node_modules engine/node_modules npm-cache
chown novix node_modules engine/node_modules npm-cache
for dir in . engine; do
  (cd "$dir"; runuser -u novix -- env PATH="$PATH" npm_config_cache="/opt/$id/npm-cache" npm ci --omit=dev --no-audit --no-fund)
done
systemd-run --unit="$id" --property=User=novix --property=NoNewPrivileges=yes --property=ProtectSystem=strict --property=ProtectHome=yes --property=PrivateTmp=yes --property=WorkingDirectory="$PWD" --setenv="PATH=$PATH" --setenv="NODE_OPTIONS=--import=$PWD/trial/vps-metrics.mjs" /bin/sh "$PWD/trial/start-private-vps.sh"
for i in $(seq 1 50); do
  if systemctl is-active --quiet "$id.service" && curl -fsS --max-time 1 http://127.0.0.1:19876/ >/dev/null; then exit 0; fi
  sleep .3
done
journalctl --no-pager -u "$id.service" -n 12
systemctl stop "$id.service"
exit 1
REMOTE
sock="/tmp/$id.sock"
ssh "${sshargs[@]}" -M -S "$sock" -fNT -o ExitOnForwardFailure=yes -o ServerAliveInterval=30 -L 127.0.0.1:19876:127.0.0.1:19876 -L 127.0.0.1:19877:127.0.0.1:19877 "$host"
echo "Private VPS preview: http://127.0.0.1:19876/"
echo "ssh -S '$sock' -O exit -p 21056 '$host' || true" >> "$results/rollback.command"
rc=0
NOVIX_EXISTING_STAGE=1 node trial/bench-live.mjs | tee "$results/browser.jsonl" || rc=1
ssh "${sshargs[@]}" "$host" "journalctl --no-pager -u '$id.service' -o cat | sed -n 's/^NOVIX_METRIC //p'" > "$results/vps.jsonl"
node trial/summarize-vps.mjs "$results/vps.jsonl" | tee "$results/usage.json"
echo "Rollback: $results/rollback.command"
exit "$rc"
