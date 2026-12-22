#!/usr/bin/env bash
# Device: ROKU_IP=<ip> ROKU_PASS=<pw> ./run.sh      writes device-trace.txt
# Engine: ENGINE=1 ./run.sh                         writes engine-trace.txt (after npm run build:cli)
set -euo pipefail
cd "$(dirname "$0")"
if [[ -n "${ENGINE:-}" ]]; then
    node ../../../../packages/node/bin/brs.cli.js --root . source/main.brs < /dev/null 2>&1 | tr -d '\r' | grep '^PROBE|' > "${OUT:-engine-trace.txt}"
    exit 0
fi
zip_dir=$(mktemp -d)
zip -qr "$zip_dir/probe.zip" manifest source components -x '*.DS_Store'
curl -s --digest -u "rokudev:$ROKU_PASS" -F mysubmit=Install -F "archive=@$zip_dir/probe.zip" "http://$ROKU_IP/plugin_install" -o /dev/null
sleep 2
# The console replays what the running app printed so far. A sleeping stdin keeps nc connected.
sleep 12 | perl -e 'alarm 12; exec @ARGV' nc "$ROKU_IP" 8085 > "$zip_dir/console.txt" || true
tr -d '\r' < "$zip_dir/console.txt" | awk '/^PROBE\|start/{n=0} /^PROBE\|/{buf[n++]=$0} END{for(i=0;i<n;i++) print buf[i]}' > "${OUT:-device-trace.txt}"
