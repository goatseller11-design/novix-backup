#!/bin/bash
set -euo pipefail
cd "$(dirname "$0")"
command -v node >/dev/null || { echo 'Node.js is required.'; exit 1; }
command -v npm >/dev/null || { echo 'npm is required.'; exit 1; }
if curl -fsS --max-time 2 http://127.0.0.1:18975/health >/dev/null 2>&1; then echo 'Port 18975 already has a running preview. Stop it before launching a new copy.'; exit 1; fi
if [ -f package-lock.json ]; then npm ci --no-audit --no-fund; else npm install --no-audit --no-fund; fi
npm test
node server.mjs &
server_pid=$!
cleanup(){ kill "$server_pid" 2>/dev/null || true; }
trap cleanup EXIT
trap 'exit 130' INT
trap 'exit 143' TERM
for i in {1..30}; do
  if ! kill -0 "$server_pid" 2>/dev/null; then echo 'Preview process stopped.'; exit 1; fi
  if curl -fsS --max-time 1 http://127.0.0.1:18975/health >/dev/null 2>&1; then break; fi
  sleep 1
done
curl -fsS --max-time 2 http://127.0.0.1:18975/health >/dev/null
printf '\nPreview: http://127.0.0.1:18975/\nKeep this Terminal window open. Automated test will run first.\n'
npm run test:browser || echo 'Browser test failed to execute; preview is still available.'
if command -v open >/dev/null; then open 'http://127.0.0.1:18975/'; fi
printf '\nPreview remains running. Press Control-C to stop it.\n'
wait "$server_pid"
