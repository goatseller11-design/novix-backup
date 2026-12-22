#!/bin/zsh -f
# Installed beside server.mjs. Keep the local service and chat data private.
set -eu
umask 077
export PATH="/usr/local/bin:/opt/homebrew/bin:/usr/bin:/bin:/usr/sbin:/sbin"
cd "${0:a:h}"
unset NOVIX_HTTPS_SHELL NOVIX_CONTENT_DOMAIN
export NOVIX_SHELL_PORT=18986 NOVIX_CONTENT_PORT=18987 NOVIX_PRIVATE_INGRESS=1
export NOVIX_CHAT_DATA_DIR="${0:a:h:h}/chat"
[[ -s "$NOVIX_CHAT_DATA_DIR/chat.sqlite" && -s "$NOVIX_CHAT_DATA_DIR/message-key.bin" ]] || exit 1
exec node server.mjs
