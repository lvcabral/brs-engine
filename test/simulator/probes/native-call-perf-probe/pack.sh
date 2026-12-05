#!/usr/bin/env bash
# Packs the probe into a sideloadable zip.
set -euo pipefail
cd "$(dirname "$0")"
rm -f native-call-perf-probe.zip
zip -r native-call-perf-probe.zip manifest source -x '*.DS_Store'
echo "Created $(pwd)/native-call-perf-probe.zip"
