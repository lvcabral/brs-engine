#!/bin/zsh
# Runs each case in its own launch.
# Device: ROKU_IP=<ip> ROKU_PASS=<pw> ./run.sh      writes device-trace.txt
# Engine: ENGINE=1 ./run.sh                         writes engine-trace.txt (npm-linked brs-cli, after npm run build:cli)
set -u
cd "$(dirname "$0")"
export NO_PROXY='*' no_proxy='*'
nap() { perl -e "select undef,undef,undef,$1"; }
cases=(${=CASES:-A1 A3 A2 B1 B2 C1 C2 D1 D2 E1 E2 F1 F2 G1 G3 G2 H1 I1 J1 K1})
if [[ -n ${ENGINE:-} ]]; then
    out=${OUT:-engine-trace.txt}; : > $out
    for c in $cases; do
        perl -e 'alarm 15; exec @ARGV' brs-cli --root . --deep-link "contentId=$c,mediaType=movie" < /dev/null 2>&1 | tr -d '\r' | grep '^PROBE|' > one.txt
        grep -vE '^PROBE\|(start|done)' one.txt >> $out
        grep -q "result=" one.txt || echo "PROBE|$c|no result" >> $out
    done
    rm -f one.txt
    exit 0
fi
IP=${ROKU_IP:?set ROKU_IP}
out=${OUT:-device-trace.txt}; : > $out
rm -f probe.zip; zip -qr probe.zip manifest source components -x '*.DS_Store'
curl -s --digest -u rokudev:${ROKU_PASS:?set ROKU_PASS} -F mysubmit=Install -F archive=@probe.zip http://$IP/plugin_install -o /dev/null
nap 3
for c in $cases; do
    curl -s -d '' http://$IP:8060/keypress/Home; nap 2
    curl -s -d '' "http://$IP:8060/launch/dev?contentId=$c&mediaType=movie"; nap 2
    : > console.txt
    ( sleep 14 | nc $IP 8085 >> console.txt ) & nap 12
    pkill -f "nc $IP 8085"; pkill -f "sleep 14"
    tr -d '\r' < console.txt | awk -v c="$c" '$0=="PROBE|start|" c{n=0;on=1} on{buf[n++]=$0} END{for(i=0;i<n;i++) print buf[i]}' > one.txt
    grep '^PROBE|' one.txt | grep -vE '^PROBE\|(start|done)' >> $out
    grep -q "result=" one.txt || { echo "PROBE|$c|no result" >> $out; grep -v '^PROBE|' one.txt | head -20 >> $out; }
    cp console.txt ${KEEP:-/dev/null} 2>/dev/null
done
rm -f one.txt console.txt probe.zip
