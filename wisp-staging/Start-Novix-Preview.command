#!/bin/zsh
set -e
cd "${0:a:h}"
export PATH="/usr/local/bin:/opt/homebrew/bin:$PATH"
# Respect the managed login preview. Avoid starting a second copy on the same ports.
if /bin/launchctl print "gui/$UID/local.novix.preview" >/dev/null 2>&1; then
  if ./local-preview/novix-preview.zsh status; then
    echo 'Cloud Gaming is ready at http://127.0.0.1:18986/?play=roblox'
    exit 0
  fi
  echo 'The managed service is starting or needs an update. See local-preview/README.md.'
  exit 1
fi
umask 077
export NOVIX_SHELL_PORT=18986 NOVIX_CONTENT_PORT=18987 NOVIX_PRIVATE_INGRESS=1
export NOVIX_CHAT_DATA_DIR="$HOME/Documents/Codex/2026-12-09/novix-major-chat-redesign-and-development/work/preview.kaXcm8"
if [[ -d "$HOME/Library/Application Support/Novix/LocalPreview/chat" ]]; then
  export NOVIX_CHAT_DATA_DIR="$HOME/Library/Application Support/Novix/LocalPreview/chat"
  [[ -s "$NOVIX_CHAT_DATA_DIR/chat.sqlite" && -s "$NOVIX_CHAT_DATA_DIR/message-key.bin" ]] || exit 1
fi
[[ -d "$NOVIX_CHAT_DATA_DIR" ]] || exit 1
exec node server.mjs
