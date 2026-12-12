#!/usr/bin/env bash
# Sideloads the probe on a dev-mode Roku, captures its console trace and a screenshot.
# Usage: ROKU_IP=<ip> ROKU_PASS=<password> ./drive.sh   (writes device-trace.txt and device-screen.jpg)
set -euo pipefail
cd "$(dirname "$0")"
: "${ROKU_IP:?set ROKU_IP}" "${ROKU_PASS:?set ROKU_PASS}"
pause() { perl -e "select undef,undef,undef,$1"; }
./pack.sh > /dev/null
curl -s --digest -u "rokudev:$ROKU_PASS" -F mysubmit=Install -F archive=@system-font-file-probe.zip "http://$ROKU_IP/plugin_install" > /dev/null
pkill -f "nc $ROKU_IP 8085" || true
curl -s -d '' "http://$ROKU_IP:8060/keypress/Home" > /dev/null; pause 2
curl -s -d '' "http://$ROKU_IP:8060/launch/dev" > /dev/null; pause 2
( sleep 20 | nc "$ROKU_IP" 8085 > device-console.txt ) &
CONSOLE=$!
pause 6
curl -s --digest -u "rokudev:$ROKU_PASS" -F mysubmit=Screenshot -F passwd= -F archive= "http://$ROKU_IP/plugin_inspect" > /dev/null
curl -s --digest -u "rokudev:$ROKU_PASS" -o device-screen.jpg "http://$ROKU_IP/pkgs/dev.jpg"
pause 1
pkill -P "$CONSOLE" || true
pkill -f "nc $ROKU_IP 8085" || true
rm -f system-font-file-probe.zip
tr -d '\r' < device-console.txt | awk '/Entering/{buf=""} {buf=buf $0 "\n"} END{printf "%s", buf}' | grep "PROBE|" > device-trace.txt || true
rm -f device-console.txt
cat device-trace.txt
