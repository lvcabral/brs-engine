#!/usr/bin/env bash
# Packs the probe into a sideloadable zip.
set -euo pipefail
cd "$(dirname "$0")"
rm -f interpreter-perf-probe.zip
zip -r interpreter-perf-probe.zip manifest source -x '*.DS_Store'
echo "Created $(pwd)/interpreter-perf-probe.zip"
