#!/bin/zsh
# Runs the probe in the engine CLI (npm-linked brs-cli, after npm run build:cli); writes engine-trace.txt.
# BRS_CLI runs another build, e.g. BRS_CLI="node /path/to/brs.cli.js"; OUT names another trace.
set -u
cd "$(dirname "$0")"
CLI=(${=BRS_CLI:-brs-cli})
out=${OUT:-engine-trace.txt}
log=console.txt
source ./collect.sh
# Texture tracking needs --debug, which slows the interpreter, so the timings come from a second run.
: > $log
$CLI --root . --debug --ecp > $log 2>&1 < /dev/null & RUN=$!
collect $log http://127.0.0.1:8060 | grep -v '^PROBE|time' > $out
kill $RUN 2>/dev/null
$CLI --root . < /dev/null 2>&1 | tr -d '\r' | grep '^PROBE|time' >> $out
rm -f $log
