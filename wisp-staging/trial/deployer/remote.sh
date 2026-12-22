#!/bin/bash
set -euo pipefail
umask 077
unit=novix-trial-20261203T212343Z-19269
stage=/opt/$unit
state=/var/lib/$unit-updates
action=${1:?}
token=${2:?}
[[ $token =~ ^[0-9a-f]{32}$ ]]
install -d -m 700 "$state"
exec 9>"$state/lock"
flock -w 10 9
cd "$stage"
[[ "$(pwd -P)" == "$stage" ]]
files=(engine/session-client.js public/index.html public/novix.js)
for f in "${files[@]}"; do
  [[ -f "$f" && "$(realpath "$f")" == "$stage/$f" ]]
done
check_unit(){
  [[ "$(systemctl show "$unit.service" -p WorkingDirectory --value)" == "$stage" &&
     "$(systemctl show "$unit.service" -p User --value)" == novix ]]
}
healthy(){
  for i in {1..40}; do
    if systemctl is-active --quiet "$unit.service" && curl --noproxy '*' --max-time 2 -fsS http://127.0.0.1:19876/ >/dev/null; then return 0; fi
    sleep .5
  done
  return 1
}
restart(){ check_unit && systemctl restart "$unit.service" && healthy; }
restore(){
  local checkpoint=$1
  (cd "$checkpoint/original" && sha256sum -c SHA256SUMS >/dev/null)
  for f in "${files[@]}"; do
    cp -p -- "$checkpoint/original/$f" "$f.novix-$token"
    mv -f -- "$f.novix-$token" "$f"
  done
  restart
}
txn=$state/$token
pending=$(cat "$state/pending" 2>/dev/null || true)
case "$action" in
  check)
    if [[ "$(systemctl show "$unit.service" -p LoadState --value)" == not-found ]]; then
      [[ -z "$(ss -Hltn '( sport = :19876 or sport = :19877 )')" ]]
      systemd-run --quiet --unit="$unit" --property=User=novix --property=NoNewPrivileges=yes --property=ProtectSystem=strict --property=ProtectHome=yes --property=PrivateTmp=yes --property=WorkingDirectory="$stage" --setenv="PATH=$PATH" --setenv="NODE_OPTIONS=--import=$stage/trial/vps-metrics.mjs" /bin/sh "$stage/trial/start-private-vps.sh"
    fi
    check_unit
    systemctl start "$unit.service"
    healthy
    ;;
  apply)
    check_unit
    [[ -z "$pending" && -d "$txn" && ! -e "$txn/original" ]]
    digest=${3:?}; [[ $digest =~ ^[a-f0-9]{64}$ ]]
    echo "$digest  $txn/update.tgz" | sha256sum -c - >/dev/null
    mkdir "$txn/original" "$txn/candidate"
    python3 - "$txn" <<'PY'
import pathlib,sys,tarfile
root=pathlib.Path(sys.argv[1])
expected={'engine/session-client.js','public/novix.js','public/index.html'}
with tarfile.open(root/'update.tgz','r:gz') as archive:
    found=set()
    for item in archive:
        name=item.name
        if name not in expected or name in found or not item.isfile() or item.size>2*1024*1024:
            raise ValueError('Unexpected archive member')
        target=root/'candidate'/name
        target.parent.mkdir(exist_ok=True)
        target.write_bytes(archive.extractfile(item).read())
        found.add(name)
    if found!=expected: raise ValueError('Incomplete staging update')
PY
    node --check "$txn/candidate/engine/session-client.js"
    node --check "$txn/candidate/public/novix.js"
    mkdir -p "$txn/original/engine" "$txn/original/public"
    for f in "${files[@]}"; do cp -p -- "$f" "$txn/original/$f"; done
    (cd "$txn/original" && sha256sum "${files[@]}" > SHA256SUMS)
    # Arm recovery before changing any files. The timer survives a client disconnect.
    systemd-run --quiet --unit="$unit-recover-$token" --on-active=15min /bin/bash "$txn/remote.sh" expire "$token"
    echo "$token" > "$state/pending"
    for f in "${files[@]}"; do
      install -m 644 "$txn/candidate/$f" "$f.novix-$token"
      mv -f -- "$f.novix-$token" "$f"
    done
    if ! restart; then restore "$txn"; rm "$state/pending"; exit 1; fi
    ;;
  originalmanifest)
    healthy
    cat "$txn/original/SHA256SUMS"
    ;;
  manifest)
    [[ $pending == "$token" ]]
    (cd "$txn/candidate" && sha256sum "${files[@]}")
    ;;
  commit)
    [[ $pending == "$token" ]]
    check_unit
    healthy
    for f in "${files[@]}"; do cmp -s "$txn/candidate/$f" "$f"; done
    echo "$token" > "$state/last.new"
    mv "$state/last.new" "$state/last"
    rm "$state/pending"
    ;;
  expire)
    [[ $pending == "$token" ]] || exit 0
    check_unit
    restore "$txn"
    rm "$state/pending"
    if [[ $(cat "$state/last" 2>/dev/null || true) == "$token" ]]; then rm "$state/last"; fi
    ;;
  rollback)
    [[ -z "$pending" ]]
    last=$(cat "$state/last"); [[ $last =~ ^[0-9a-f]{32}$ ]]
    check_unit
    restore "$state/$last"
    rm "$state/last"
    ;;
  *) exit 2;;
esac
