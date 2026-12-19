#!/usr/bin/env bash
# Packs the probe into a sideloadable zip.
set -euo pipefail
cd "$(dirname "$0")"
rm -f native-call-scope-probe.zip
zip -qr native-call-scope-probe.zip manifest source components -x '*.DS_Store'
echo "Created $(pwd)/native-call-scope-probe.zip"
