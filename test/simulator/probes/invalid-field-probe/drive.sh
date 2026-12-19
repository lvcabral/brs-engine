#!/bin/zsh
# Runs the sideloaded probe on a device and writes its PROBE lines (and the type mismatch messages between
# them) to $OUT (default ./device-trace.txt). Sideload ./pack.sh's zip first.
#   ROKU_IP=<ip> ./drive.sh [launch query, e.g. pass=behave or from=40]
set -u
cd "$(dirname "$0")"
IP=${ROKU_IP:?set ROKU_IP}
OUT=${OUT:-./device-trace.txt}
RAW=$(mktemp)
nap() { perl -e "select undef,undef,undef,$1"; }
curl -s -d '' http://$IP:8060/keypress/Home; nap 5
curl -s -d '' "http://$IP:8060/launch/dev${1:+?$1}" -w "launch: %{http_code}\n"; nap 2
# The launch drops console clients, so reconnect; nc's stdin stays open, at EOF the device hangs up.
( while true; do sleep 600 | nc $IP 8085 >> $RAW; nap 0.5; done ) & LOOP=$!
deadline=$((SECONDS + ${LIMIT:-240}))
while (( SECONDS < deadline )); do
    tr -d '\r' < $RAW | awk '/^PROBE\|start/{f=1} f && /^PROBE\|done|EXIT_/{exit 1}' || break
    nap 1
done
nap 1
kill $LOOP 2>/dev/null
pkill -f "nc $IP 8085" 2>/dev/null
pkill -f "sleep 600" 2>/dev/null
# Keeps this run only (the console replays earlier ones), without the PROBE|try lines.
tr -d '\r' < $RAW | awk '/^PROBE\|start/{n=0} {buf[n++]=$0} END{for (i = 0; i < n; i++) print buf[i]}' \
    | grep -E '^PROBE\|(start|sw|set|bh|done)|Type mismatch' | grep -v '|writing$' > $OUT
echo "Wrote $OUT ($(grep -c '^PROBE' $OUT) PROBE lines); last: $(grep '^PROBE' $OUT | tail -1)"
