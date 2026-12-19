#!/usr/bin/env bash
# Runs the probe on the engine CLI: writes engine-trace.txt and engine-page{1..16}.png.
# Play (over ECP) changes the page, Ctrl+S saves the screen and Ctrl+D quits.
set -euo pipefail
cd "$(dirname "$0")"
pause() { perl -e "select undef,undef,undef,$1"; }
./pack.sh > /dev/null
rm -f engine-shot.png engine-console.txt
{
    pause 5
    for page in 1 2 3 4 5 6 7 8 9 10 11 12 13 14 15 16; do
        printf '\x13'; pause 1.5
        mv engine-shot.png "engine-page$page.png" 2> /dev/null || true
        curl -s -d '' "http://127.0.0.1:8060/keypress/Play" > /dev/null; pause 2
    done
    printf '\x04'; pause 1
} | script -q /dev/null brs-cli label-newline-probe.zip --ecp --snapshot engine-shot.png > engine-console.txt 2>&1 || true
tr -d '\r' < engine-console.txt | perl -pe 's/\e\[[0-9;]*m//g' | grep -o "PROBE|.*" > engine-trace.txt || true
rm -f engine-console.txt label-newline-probe.zip
