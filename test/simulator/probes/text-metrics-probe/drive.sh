#!/usr/bin/env bash
# Sideloads the probe on a dev-mode Roku, screenshots its two pages and captures the console.
# Usage: ROKU_IP=<ip> ROKU_PASS=<password> ./drive.sh   (writes device-page{1,2}.jpg and device-trace.txt)
set -euo pipefail
cd "$(dirname "$0")"
: "${ROKU_IP:?set ROKU_IP}" "${ROKU_PASS:?set ROKU_PASS}"
pause() { perl -e "select undef,undef,undef,$1"; }
shot() {
    curl -s --digest -u "rokudev:$ROKU_PASS" -F mysubmit=Screenshot -F passwd= -F archive= "http://$ROKU_IP/plugin_inspect" > /dev/null
    curl -s --digest -u "rokudev:$ROKU_PASS" -o "$1" "http://$ROKU_IP/pkgs/dev.jpg"
}
./pack.sh > /dev/null
pkill -f "nc $ROKU_IP 8085" || true
( sleep 90 | nc "$ROKU_IP" 8085 > device-console.txt ) &
CONSOLE=$!
pause 1
curl -s --digest -u "rokudev:$ROKU_PASS" -F mysubmit=Install -F archive=@text-metrics-probe.zip "http://$ROKU_IP/plugin_install" > /dev/null
pause 8; shot device-page1.jpg
curl -s -d '' "http://$ROKU_IP:8060/keypress/Play" > /dev/null; pause 3; shot device-page2.jpg
pause 1
pkill -P "$CONSOLE" || true
rm -f text-metrics-probe.zip
tr -d '\r' < device-console.txt | awk '/PROBE\|start/{buf=""} {buf=buf $0 "\n"} END{printf "%s", buf}' | grep "PROBE|" > device-trace.txt || true
rm -f device-console.txt
wc -l device-trace.txt
