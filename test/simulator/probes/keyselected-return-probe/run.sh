#!/bin/bash
# Device: ROKU_IP=<ip> ROKU_PASS=<password> ./run.sh   -> device-trace.txt
# Engine: ENGINE=1 ./run.sh (after npm run build:cli)   -> engine-trace.txt
# Answers each PROBE|ready line with Select, then Play. Stops only the processes it started.
set -u
HERE=$(cd "$(dirname "$0")" && pwd)
TMP=$(mktemp -d); RAW="$TMP/raw.txt"; : > "$RAW"
nap() { perl -e "select undef,undef,undef,$1"; }
mkfifo "$TMP/stdin"; exec 3<> "$TMP/stdin" # an open stdin: the device hangs up when nc's is at EOF
RUN=
trap '[ -n "$RUN" ] && { kill $RUN; wait $RUN; } 2>/dev/null; rm -rf "$TMP"' EXIT
if [ -n "${ENGINE:-}" ]; then
    IP=127.0.0.1; OUT=engine-trace.txt
    brs-cli --root "$HERE" --ecp <&3 > "$RAW" 2>&1 & RUN=$!
else
    IP=${ROKU_IP:?set ROKU_IP}; OUT=device-trace.txt
    (cd "$HERE" && zip -qr "$TMP/probe.zip" manifest source components data)
    curl -s -m 30 --digest -u "rokudev:${ROKU_PASS:?set ROKU_PASS}" -F mysubmit=Install -F "archive=@$TMP/probe.zip" "http://$IP/plugin_install" |
        grep -oE "Install (Success|Failure)[^\"<']*" | head -1
    curl -s -d '' "http://$IP:8060/keypress/Home"; nap 2
    curl -s -d '' "http://$IP:8060/launch/dev"; nap 2.5
    nc "$IP" 8085 <&3 > "$RAW" & RUN=$!
fi
lines() { tr -d '\r' < "$RAW" | awk '/^PROBE\|start/{b=""} {b=b $0 "\n"} END{printf "%s", b}' | grep "^PROBE|"; }
key() { curl -s -m 5 -d '' "http://$IP:8060/keypress/$1"; }
# The console replays earlier runs on connect, so skip whatever is there before this run starts.
nap 1; SKIP=$(grep -c "^PROBE|start" "$RAW")
for _ in $(seq 1 60); do [ "$(grep -c "^PROBE|start" "$RAW")" -gt "$SKIP" ] && break; nap 0.25; done
nap 1; key Play
seen=0
for _ in $(seq 1 240); do
    lines | grep -q "PROBE|done" && break
    n=$(lines | grep -c "PROBE|ready")
    if [ "$n" -gt "$seen" ]; then seen=$n; nap 0.6; key Select; nap 0.8; key Play; fi
    nap 0.2
done
lines > "$HERE/$OUT"
cat "$HERE/$OUT"
lines | grep -q "PROBE|done" || { echo "INCOMPLETE; raw console:"; tail -40 "$RAW"; exit 1; }
