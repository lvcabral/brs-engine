#!/bin/zsh
# Sideloads the probe, runs it and writes device-trace.txt (only when the run completes).
# Usage: ROKU_IP=<ip> ROKU_PASS=<pw> ./run-device.sh
set -u
cd "$(dirname "$0")"
IP=${ROKU_IP:?set ROKU_IP}
PASS=${ROKU_PASS:?set ROKU_PASS}
export NO_PROXY='*' no_proxy='*'
nap() { perl -e "select undef,undef,undef,$1"; }
fail() { echo "$1; device-trace.txt not updated" >&2; exit 1; }
# The console output since the last start of the probe.
last_run() { tr -d '\r' < $log | awk '/PROBE\|start/{n=0} {buf[n++]=$0} END{for(i=0;i<n;i++) print buf[i]}'; }

./pack.sh > /dev/null || fail "Packing failed"
# The installer answers 200 even when it rejects the package.
response=$(curl -sS -f --digest -u "rokudev:$PASS" -F mysubmit=Install -F archive=@interpreter-perf-probe.zip http://$IP/plugin_install) \
    || fail "Sideload failed"
[[ $response == *"Install Failure"* ]] && fail "The device rejected the package"
nap 3
curl -s -d '' http://$IP:8060/keypress/Home; nap 2
# Launch before connecting: the console replays its history, which can hold an earlier complete run.
curl -sS -f -d '' http://$IP:8060/launch/dev || fail "Launch failed"
nap 2
log=console.txt
: > $log
( while true; do sleep 600 | nc $IP 8085 >> $log; nap 0.5; done ) & LOOP=$!
run=""
deadline=$((SECONDS + 300))
while (( SECONDS < deadline )); do
    run=$(last_run)
    [[ $run == *"PROBE|done"* ]] && break
    nap 1
done
kill $LOOP 2>/dev/null; pkill -f "nc $IP 8085" 2>/dev/null
rm -f $log
[[ $run == *"PROBE|start"*"PROBE|done"* ]] || fail "The probe didn't finish"
print -r -- "$run" | grep -E '^PROBE\|' | grep -vE '^PROBE\|(start|done)$' > device-trace.txt
