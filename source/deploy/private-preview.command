#!/bin/zsh
set -eu
cd "${0:A:h}"
preview=http://127.0.0.1:8794
sample=http://g-upload-114.novix.localhost:8795/uploads/html-main-2/114-fix2.html
dns_pid=''
socket_dir=''
cleanup(){
  if [[ -n "$socket_dir" ]]; then
    ssh -S "$socket_dir/control" -O exit -p 21056 root@fr2.switched.cloud 2>/dev/null || true
    rmdir "$socket_dir" 2>/dev/null || true
  fi
  if [[ -n "$dns_pid" ]]; then kill "$dns_pid" 2>/dev/null || true; fi
}
trap cleanup EXIT
trap 'exit 0' INT TERM
if ! dig +time=1 +tries=1 +short @127.0.0.1 -p 18953 g-upload-114.novix.localhost | grep -qx 127.0.0.1; then
  /usr/bin/ruby ./mac-preview-dns.rb &
  dns_pid=$!
fi
ready(){
  curl --noproxy '*' -fsS --max-time 6 "$preview/preview-config.json" | grep -q '"gameOrigin"' &&
    curl --noproxy '*' -fsSI --max-time 6 "$sample" >/dev/null
}
if ! ready 2>/dev/null; then
  socket_dir=$(mktemp -d /private/tmp/novix-preview.XXXXXXXX)
  echo 'Connect to the private Novix VPS. Leave this window open while browsing.'
  ssh -M -S "$socket_dir/control" -o StrictHostKeyChecking=yes -o ExitOnForwardFailure=yes \
    -o ServerAliveInterval=20 -o ServerAliveCountMax=3 -fN \
    -L 127.0.0.1:8794:127.0.0.1:8794 -L 127.0.0.1:8795:127.0.0.1:8795 -p 21056 root@fr2.switched.cloud
  if ! ready; then echo 'The private shell or game host could not be reached. Check the two forwards and the Novix resolver.'; exit 1; fi
fi
open "$preview/"
echo 'Private preview connected. Leave the SSH window open.'
if [[ -n "$socket_dir" ]]; then
  while ssh -S "$socket_dir/control" -O check -p 21056 root@fr2.switched.cloud 2>/dev/null; do sleep 15; done
  echo 'SSH disconnected. Open this launcher again to reconnect.'
elif [[ -n "$dns_pid" ]]; then
  wait "$dns_pid"
fi
