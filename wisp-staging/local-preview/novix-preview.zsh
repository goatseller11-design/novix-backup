#!/bin/zsh -f
# User-only, loopback Novix preview. No remote deployment or game login.
set -eu
umask 077
export PATH="/usr/local/bin:/opt/homebrew/bin:/usr/bin:/bin:/usr/sbin:/sbin"
root="${0:a:h:h}"
label=local.novix.preview
domain="gui/$UID"
plist="$HOME/Library/LaunchAgents/$label.plist"
url='http://127.0.0.1:18986'
launcher="$HOME/Library/Application Support/Novix/LocalPreview/app/run.zsh"
is_loaded() { launchctl print "$domain/$label" >/dev/null 2>&1; }
is_ready() {
  curl -q -fsS --noproxy '*' --max-time 2 "$url/novix.js" 2>/dev/null | cmp -s - "$root/public/novix.js"
}
await_preview() {
  for n in {1..50}; do
    if is_ready; then return 0; fi
    sleep 0.2
  done
  echo "The preview did not start. Check the server path and ports 18986 and 18987." >&2
  return 1
}
owned_config() {
  [[ -f "$plist" && ! -L "$plist" && "$(plutil -extract Label raw "$plist")" == "$label" &&
      "$(plutil -extract ProgramArguments.2 raw "$plist")" == "$launcher" ]]
}
case "${1:-status}" in
 install)
  if [[ ! -x "$launcher" ]]; then "$root/local-preview/prepare.zsh"; fi
  [[ -x "$launcher" && -r "$root/public/novix.js" && -r "$root/server.mjs" ]] || exit 1
  node -e 'if(Number(process.versions.node.split(".")[0])<24)process.exit(1)'
  if [[ -e "$plist" || -L "$plist" ]] || is_loaded; then
    owned_config || { echo 'Another preview has this name. Nothing changed.' >&2; exit 1; }
  fi
  if is_loaded; then await_preview; echo "$url"; exit 0; fi
  for port in 18986 18987; do
    if lsof -nP -iTCP:$port -sTCP:LISTEN >/dev/null; then
      echo "Port $port is already in use. Kept the running app." >&2; exit 1
    fi
  done
  mkdir -p "$HOME/Library/LaunchAgents"
  tmp=$(mktemp "$HOME/Library/LaunchAgents/.novix.XXXXXX")
  trap 'if [[ -f "$tmp" ]]; then unlink "$tmp"; fi' EXIT
  plutil -create xml1 "$tmp"
  plutil -insert Label -string "$label" "$tmp"
  plutil -insert ProgramArguments -array "$tmp"
  plutil -insert ProgramArguments.0 -string /bin/zsh "$tmp"
  plutil -insert ProgramArguments.1 -string -f "$tmp"
  plutil -insert ProgramArguments.2 -string "$launcher" "$tmp"
  plutil -insert RunAtLoad -bool YES "$tmp"
  plutil -insert KeepAlive -dictionary "$tmp"
  plutil -insert KeepAlive.SuccessfulExit -bool NO "$tmp"
  plutil -insert ThrottleInterval -integer 15 "$tmp"
  plutil -insert Umask -integer 63 "$tmp"
  plutil -lint "$tmp"
  mv "$tmp" "$plist"
  if ! launchctl bootstrap "$domain" "$plist" || ! await_preview; then
    launchctl print "$domain/$label" 2>/dev/null | grep -E 'state =|exit code|reason =' || true
    if is_loaded; then launchctl bootout "$domain/$label"; fi
    if owned_config; then unlink "$plist"; fi
    exit 1
  fi
  echo "Novix will start at login. $url"
  ;;
 status)
  if owned_config && is_loaded && is_ready; then echo "Novix is running at $url"; else echo 'Novix login service is not ready.'; exit 1; fi
  ;;
 update)
  owned_config && is_loaded || exit 1
  "$root/local-preview/prepare.zsh"
  launchctl kickstart -k "$domain/$label"
  await_preview
  ;;
 restart)
  owned_config && is_loaded || exit 1
  launchctl kickstart -k "$domain/$label"
  await_preview
  ;;
 remove)
  owned_config || { echo 'No matching Novix login item found.'; exit 1; }
  if is_loaded; then launchctl bootout "$domain/$label"; fi
  unlink "$plist"
  echo 'Novix preview stopped and removed from login. Your project and data are unchanged.'
  ;;
 *) echo 'Use install, status, update, restart, or remove.' >&2; exit 2;;
esac
