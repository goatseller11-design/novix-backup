#!/bin/bash
set -euo pipefail
here=$(cd "$(dirname "$0")" && pwd -P)
tmp=$(mktemp -d)
trap 'rm -rf "$tmp"' EXIT
export fixture="$tmp/stage" PATH="$tmp/bin:$PATH"
mkdir -p "$fixture/engine" "$fixture/public" "$tmp/bin"
for f in engine/session-client.js public/index.html public/novix.js; do echo '// original' > "$fixture/$f"; done
sed -e "s|^stage=/opt/.*|stage=$fixture|" -e "s|^state=/var/lib/.*|state=$tmp/state|" "$here/remote.sh" > "$tmp/remote.sh"
for tool in systemd-run flock curl; do ln -s /usr/bin/true "$tmp/bin/$tool"; done
cat > "$tmp/bin/systemctl" <<'MOCK'
#!/bin/sh
case "$*" in
 *WorkingDirectory*) echo "$fixture";;
 *User*) echo novix;;
esac
MOCK
chmod +x "$tmp/bin/systemctl"
token=00000000000000000000000000000001
call(){ bash "$tmp/remote.sh" "$1" "$token" "${2:-}"; }
call check
setup(){
  txn=$tmp/state/$token
  mkdir "$txn"
  cp "$here/../../rollback/language-session-delta.tgz" "$txn/update.tgz"
  digest=$(shasum -a 256 "$txn/update.tgz" | awk '{print $1}')
}
setup
if call apply 0000000000000000000000000000000000000000000000000000000000000000; then exit 1; fi
call apply "$digest"
cmp "$fixture/engine/session-client.js" "$here/../../engine/session-client.js"
call commit
call expire
cmp "$fixture/engine/session-client.js" "$here/../../engine/session-client.js"
call rollback
grep -Fx '// original' "$fixture/engine/session-client.js"
token=00000000000000000000000000000002
setup
call apply "$digest"
call expire
for f in engine/session-client.js public/index.html public/novix.js; do grep -Fx '// original' "$fixture/$f"; done
token=00000000000000000000000000000003
setup
python3 - "$txn/update.tgz" <<'PY'
import sys,tarfile
with tarfile.open(sys.argv[1],'w:gz') as t:t.addfile(tarfile.TarInfo('../outside'))
PY
if call apply "$(shasum -a 256 "$txn/update.tgz"|awk '{print $1}')"; then exit 1; fi
[[ ! -e "$tmp/state/pending" && ! -e "$txn/outside" ]]
echo 'PASS: update, commit, manual rollback, disconnect recovery, checksum and unsafe member rejection.'
