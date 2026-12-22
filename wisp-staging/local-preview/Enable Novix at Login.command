#!/bin/zsh -f
set -eu
cd "${0:a:h}"
exec ./novix-preview.zsh install
