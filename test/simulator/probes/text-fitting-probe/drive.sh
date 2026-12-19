#!/usr/bin/env bash
# Sideloads the probe on a dev-mode Roku, screenshots its three pages and captures the console.
# Usage: ROKU_IP=<ip> ROKU_PASS=<password> ./drive.sh   (writes device-page{1,2,3}.jpg and device-console.txt)
set -euo pipefail
cd "$(dirname "$0")"
: "${ROKU_IP:?set ROKU_IP}" "${ROKU_PASS:?set ROKU_PASS}"
pause() { perl -e "select undef,undef,undef,$1"; }
shot() {
    curl -s --digest -u "rokudev:$ROKU_PASS" -F mysubmit=Screenshot -F passwd= -F archive= "http://$ROKU_IP/plugin_inspect" > /dev/null
    curl -s --digest -u "rokudev:$ROKU_PASS" -o "$1" "http://$ROKU_IP/pkgs/dev.jpg"
}
./pack.sh > /dev/null
curl -s --digest -u "rokudev:$ROKU_PASS" -F mysubmit=Install -F archive=@text-fitting-probe.zip "http://$ROKU_IP/plugin_install" > /dev/null
pkill -f "nc $ROKU_IP 8085" || true
curl -s -d '' "http://$ROKU_IP:8060/keypress/Home" > /dev/null; pause 2
curl -s -d '' "http://$ROKU_IP:8060/launch/dev" > /dev/null; pause 3
( sleep 60 | nc "$ROKU_IP" 8085 > device-console.txt ) &
CONSOLE=$!
pause 4; shot device-page1.jpg
curl -s -d '' "http://$ROKU_IP:8060/keypress/Play" > /dev/null; pause 3; shot device-page2.jpg
curl -s -d '' "http://$ROKU_IP:8060/keypress/Play" > /dev/null; pause 3; shot device-page3.jpg
pause 1
pkill -P "$CONSOLE" || true
rm -f text-fitting-probe.zip
tr -d '\r' < device-console.txt | awk '/Entering/{buf=""} {buf=buf $0 "\n"} END{printf "%s", buf}' | grep "PROBE|" > device-trace.txt || true
rm -f device-console.txt
cat device-trace.txt
