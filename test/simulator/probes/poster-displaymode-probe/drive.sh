#!/usr/bin/env bash
# Sideloads the probe on a dev-mode Roku, captures the console and screenshots the boxes page.
# Usage: ROKU_IP=<ip> ROKU_PASS=<password> ./drive.sh   (writes device-trace.txt, device-errors.txt, device-page.jpg)
set -euo pipefail
cd "$(dirname "$0")"
: "${ROKU_IP:?set ROKU_IP}" "${ROKU_PASS:?set ROKU_PASS}"
pause() { perl -e "select undef,undef,undef,$1"; }
./pack.sh > /dev/null
curl -s --digest -u "rokudev:$ROKU_PASS" -F mysubmit=Install -F archive=@poster-displaymode-probe.zip "http://$ROKU_IP/plugin_install" > /dev/null
pkill -f "nc $ROKU_IP 8085" || true
curl -s -d '' "http://$ROKU_IP:8060/keypress/Home" > /dev/null; pause 2
# The console drops its clients when the app launches: reconnect until the run is over.
: > device-console.txt
( while :; do sleep 600 | nc "$ROKU_IP" 8085 >> device-console.txt; done ) &
CONSOLE=$!
pause 1
curl -s -d '' "http://$ROKU_IP:8060/launch/dev" > /dev/null
pause 11
curl -s --digest -u "rokudev:$ROKU_PASS" -F mysubmit=Screenshot -F passwd= -F archive= "http://$ROKU_IP/plugin_inspect" > /dev/null
curl -s --digest -u "rokudev:$ROKU_PASS" -o device-page.jpg "http://$ROKU_IP/pkgs/dev.jpg"
pause 1
kill "$CONSOLE" 2> /dev/null || true
pkill -f "nc $ROKU_IP 8085" || true
pkill -f "sleep 600" || true
rm -f poster-displaymode-probe.zip
# Keep the last run: from the last compile line (XML errors are printed before "Entering").
tr -d '\r' < device-console.txt | awk '/Compiling dev/{buf=""} {buf=buf $0 "\n"} END{printf "%s", buf}' > device-console-last.txt
grep -iE "error|warning|BRIGHTSCRIPT" device-console-last.txt > device-errors.txt || true
grep -v "^\s*$" device-console-last.txt | awk '/^PROBE\|/{if(l!="")print l; l=$0; next} {if(l!="")l=l "\\n" $0} END{if(l!="")print l}' | grep "^PROBE|" > device-trace.txt || true
rm -f device-console.txt device-console-last.txt
cat device-trace.txt
