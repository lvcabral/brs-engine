#!/usr/bin/env bash
# Runs the probe on the engine CLI: writes engine-trace.txt and engine-page{1,2}.png.
# BRS_CLI picks the CLI (default: brs-cli on PATH).
set -euo pipefail
cd "$(dirname "$0")"
CLI="${BRS_CLI:-brs-cli}"
pause() { perl -e "select undef,undef,undef,$1"; }
./pack.sh > /dev/null
rm -f engine-shot.png engine-console.txt
{
    pause 6
    for page in 1 2; do
        printf '\x13'; pause 1.5
        mv engine-shot.png "engine-page$page.png" 2> /dev/null || true
        curl -s -d '' "http://127.0.0.1:8060/keypress/Play" > /dev/null; pause 2
    done
    printf '\x04'; pause 1
} | script -q /dev/null $CLI text-metrics-probe.zip --ecp --snapshot engine-shot.png > engine-console.txt 2>&1 || true
tr -d '\r' < engine-console.txt | perl -pe 's/\e\[[0-9;]*m//g' | grep -o "PROBE|.*" > engine-trace.txt || true
rm -f engine-console.txt text-metrics-probe.zip
wc -l engine-trace.txt
