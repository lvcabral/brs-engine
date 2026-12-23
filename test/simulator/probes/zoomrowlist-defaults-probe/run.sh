#!/bin/zsh
# Usage: run.sh <fhd|hd>. Writes $OUT_DIR/trace-<res>.txt (default ./out).
#   Device: ROKU_IP=<ip> ROKU_PASS=<pw> ./run.sh fhd      Engine: ENGINE=1 ./run.sh fhd
set -u
cd "$(dirname "$0")"
RES=${1:-fhd}
OUT=${OUT_DIR:-$PWD/out}
mkdir -p $OUT/$RES
OUT=$(cd $OUT && pwd)
rm -f $OUT/$RES.zip
cp -R source components $OUT/$RES/
sed "s/ui_resolutions=.*/ui_resolutions=$RES/" manifest > $OUT/$RES/manifest
(cd $OUT/$RES && zip -qr ../$RES.zip manifest source components)
CONSOLE=$OUT/console-$RES.txt
: > $CONSOLE
nap() { perl -e "select undef,undef,undef,$1"; }
if [[ -n ${ENGINE:-} ]]; then
    ${BRS_CLI:-brs-cli} $OUT/$RES.zip > $CONSOLE 2>&1 < /dev/null
else
    IP=${ROKU_IP:?}
    curl -s --digest -u rokudev:${ROKU_PASS:?} -F mysubmit=Install -F archive=@$OUT/$RES.zip http://$IP/plugin_install -o /dev/null
    curl -s -d '' http://$IP:8060/keypress/Home; nap 2
    curl -s -d '' http://$IP:8060/launch/dev; nap 3
    # nc needs an open stdin, or the console hangs up. The launch drops console clients, so reconnect.
    ( while true; do sleep 60 | nc $IP 8085 >> $CONSOLE; nap 0.5; done ) & LOOP=$!
    for i in {1..45}; do
        [[ $(tail -20 $CONSOLE) == *"PROBE|noDecoration|"*"PROBE|done"* ]] && break
        nap 1
    done
    kill $LOOP; pkill -f "nc $IP 8085"
fi
tr -d '\r' < $CONSOLE | awk '/PROBE\|boot\|start/{n=0; delete seen} !seen[$0]++ {b[n++]=$0} END{for(i=0;i<n;i++) print b[i]}' | grep '^PROBE|' > $OUT/trace-$RES.txt
wc -l $OUT/trace-$RES.txt
