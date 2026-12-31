#!/usr/bin/env bash
# Packs the probe into a sideloadable zip.
set -euo pipefail
cd "$(dirname "$0")"
rm -f poster-displaymode-probe.zip
zip -r poster-displaymode-probe.zip manifest source components images -x '*.DS_Store'
echo "Created $(pwd)/poster-displaymode-probe.zip"
