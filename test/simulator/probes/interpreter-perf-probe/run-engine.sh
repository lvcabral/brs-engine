#!/bin/zsh
# Runs the probe in the engine CLI (after npm run build:cli); writes engine-trace.txt.
set -u
cd "$(dirname "$0")"
node ${BRS_CLI:-../../../../packages/node/bin/brs.cli.js} --root . 2>&1 | tr -d '\r' | grep -E '^PROBE\|' | grep -vE '^PROBE\|(start|done)$' > engine-trace.txt
