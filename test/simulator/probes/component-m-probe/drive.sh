#!/bin/zsh
# Runs the probe, answering its PROBE|await|<Key> lines with ECP keypresses.
# Device: ROKU_IP=<ip> ROKU_PASS=<pw> ./drive.sh      writes device-trace.txt
# Engine: ENGINE=1 ./drive.sh                         writes engine-trace.txt (npm-linked brs-cli, after npm run build:cli)
set -u
cd "$(dirname "$0")"
export NO_PROXY='*' no_proxy='*'
nap() { perl -e "select undef,undef,undef,$1"; }
log=console.txt
: > $log
if [[ -n ${ENGINE:-} ]]; then
    IP=127.0.0.1
    out=${OUT:-engine-trace.txt}
    brs-cli --root . --ecp > $log 2>&1 < /dev/null & RUN=$!
else
    IP=${ROKU_IP:?set ROKU_IP}
    out=${OUT:-device-trace.txt}
    ./pack.sh > /dev/null
    curl -s --digest -u rokudev:${ROKU_PASS:?set ROKU_PASS} -F mysubmit=Install -F archive=@component-m-probe.zip http://$IP/plugin_install -o /dev/null
    nap 3
    curl -s -d '' http://$IP:8060/keypress/Home; nap 2
    curl -s -d '' http://$IP:8060/launch/dev; nap 3
    ( while true; do sleep 600 | nc $IP 8085 >> $log; nap 0.5; done ) & RUN=$!
fi
# Lines of the current run only: the device console replays earlier ones.
current() { tr -d '\r' < $log | awk '/^PROBE\|start/{n=0} {buf[n++]=$0} END{for(i=0;i<n;i++) print buf[i]}' | grep '^PROBE|'; }
answered=0
deadline=$((SECONDS + 60))
while (( SECONDS < deadline )); do
    current | grep -q '^PROBE|done' && break
    awaits=(${(f)"$(current | sed -n 's/^PROBE|await|//p')"})
    if (( ${#awaits} > answered )); then
        answered=$((answered + 1))
        curl -s -d '' http://$IP:8060/keypress/${awaits[$answered]}
    fi
    nap 0.5
done
kill $RUN 2>/dev/null
[[ -z ${ENGINE:-} ]] && { pkill -f "nc $IP 8085"; pkill -f "sleep 600"; }
current | grep -vE '^PROBE\|(start|done|await)' > $out
[[ -n ${KEEP:-} ]] || rm -f $log
