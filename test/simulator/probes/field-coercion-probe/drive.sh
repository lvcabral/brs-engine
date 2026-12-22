#!/bin/zsh
# Sideloads the probe, runs it on a device and writes its PROBE lines (and the errors between them) to $OUT
# (default ./device-trace.txt), plus a screenshot of the Posters to ./device-posters.jpg.
#   ROKU_IP=<ip> ROKU_PASS=<password> ./drive.sh
set -u
cd "$(dirname "$0")"
IP=${ROKU_IP:?set ROKU_IP}
PASS=${ROKU_PASS:?set ROKU_PASS}
OUT=${OUT:-./device-trace.txt}
RAW=$(mktemp)
nap() { perl -e "select undef,undef,undef,$1"; }
./pack.sh > /dev/null
curl -s --digest -u rokudev:$PASS -F mysubmit=Install -F archive=@field-coercion-probe.zip http://$IP/plugin_install \
    -o /dev/null -w "install: %{http_code}\n"
nap 2
curl -s -d '' http://$IP:8060/keypress/Home; nap 4
curl -s -d '' "http://$IP:8060/launch/dev" -w "launch: %{http_code}\n"; nap 2
# The launch drops console clients, so reconnect; nc's stdin stays open, at EOF the device hangs up.
( while true; do sleep 600 | nc $IP 8085 >> $RAW; nap 0.5; done ) & LOOP=$!
deadline=$((SECONDS + ${LIMIT:-180}))
while (( SECONDS < deadline )); do
    tr -d '\r' < $RAW | awk '/^PROBE\|start/{f=1} f && /^PROBE\|done|EXIT_/{exit 1}' || break
    nap 1
done
nap 1
curl -s --digest -u rokudev:$PASS -F mysubmit=Screenshot -F passwd= -F archive= http://$IP/plugin_inspect -o /dev/null
curl -s --digest -u rokudev:$PASS http://$IP/pkgs/dev.jpg -o device-posters.jpg
kill $LOOP 2>/dev/null
pkill -f "nc $IP 8085" 2>/dev/null
pkill -f "sleep 600" 2>/dev/null
# Keeps this run only (the console replays earlier ones).
tr -d '\r' < $RAW | awk '/^PROBE\|start/{n=0} {buf[n++]=$0} END{for (i = 0; i < n; i++) print buf[i]}' \
    | grep -E '^PROBE\||ERROR: roSGNode' > $OUT
echo "Wrote $OUT ($(grep -c '^PROBE' $OUT) PROBE lines); last: $(grep '^PROBE' $OUT | tail -1)"
