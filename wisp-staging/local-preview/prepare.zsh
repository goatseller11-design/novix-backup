#!/bin/zsh -f
# Package only the application files. Keep all user state out of releases.
set -eu
umask 077
export PATH="/usr/local/bin:/opt/homebrew/bin:/usr/bin:/bin:/usr/sbin:/sbin"
root="${0:a:h:h}"
cd "$root"
homeDir="$HOME/Library/Application Support/Novix/LocalPreview"
sourceData="$HOME/Documents/Codex/2026-12-09/novix-major-chat-redesign-and-development/work/preview.kaXcm8"
[[ ! -L "$homeDir" && ! -L "$homeDir/chat" && ! -L "$homeDir/app" ]] || exit 1
mkdir -p "$homeDir"
chmod 700 "$homeDir"
if [[ ! -d "$homeDir/chat" ]]; then
  [[ -s "$sourceData/chat.sqlite" && -s "$sourceData/message-key.bin" ]] || { echo "Existing preview data is required."; exit 1; }
  if lsof -t "$sourceData/chat.sqlite" >/dev/null 2>&1; then echo "The original preview still has the database open."; exit 1; fi
  tmpData=$(mktemp -d "$homeDir/chat.XXXXXX")
  (
    cd "$tmpData"
    sqlite3 -readonly "$sourceData/chat.sqlite" '.backup chat.sqlite'
    cp "$sourceData/message-key.bin" message-key.bin
    chmod 600 chat.sqlite message-key.bin
    cmp -s "$sourceData/message-key.bin" message-key.bin
    [[ "$(stat -f '%z' message-key.bin)" == 32 ]]
    [[ "$(sqlite3 chat.sqlite 'pragma integrity_check;')" == ok ]]
    current=$(sqlite3 -readonly "$sourceData/chat.sqlite" '.sha3sum --schema')
    snapshot=$(sqlite3 chat.sqlite '.sha3sum --schema')
    [[ -n "$current" && "$snapshot" == "$current" ]]
  )
  mv "$tmpData" "$homeDir/chat"
  echo 'Verified the local database snapshot and encryption key.'
fi
[[ -s "$homeDir/chat/chat.sqlite" && -s "$homeDir/chat/message-key.bin" ]] || { echo 'Restore the existing preview data first.'; exit 1; }
build=$(mktemp -d "$homeDir/build.XXXXXX")
cp -cR public engine runtime games node_modules package.json package-lock.json server.mjs chat-service.mjs chat-moderation.mjs chat-conversations.mjs "$build/"
cp local-preview/run.zsh "$build/run.zsh"
chmod 700 "$build/run.zsh"
node --check "$build/server.mjs"
node --check "$build/engine/session-client.js"
node --check "$build/public/novix.js"
cmp public/novix-brand-logos/roblox.png "$build/public/novix-brand-logos/roblox.png"
if [[ -e "$homeDir/app" ]]; then
  [[ -f "$homeDir/app/run.zsh" ]] || exit 1
  last=$(mktemp -d "$homeDir/previous.XXXXXX")
  mv "$homeDir/app" "$last/app"
fi
if ! mv "$build" "$homeDir/app"; then
  if [[ -n "${last:-}" ]]; then mv "$last/app" "$homeDir/app"; fi
  exit 1
fi
echo 'Novix application ready.'
