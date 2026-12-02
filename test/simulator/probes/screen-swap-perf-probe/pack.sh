#!/usr/bin/env bash
# Packs the probe into a sideloadable zip.
set -euo pipefail
cd "$(dirname "$0")"
rm -f screen-swap-perf-probe.zip
zip -r screen-swap-perf-probe.zip manifest source -x '*.DS_Store'
echo "Created $(pwd)/screen-swap-perf-probe.zip"
