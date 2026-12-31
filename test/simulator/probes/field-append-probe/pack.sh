#!/usr/bin/env bash
# Packs the probe into a sideloadable zip.
set -euo pipefail
cd "$(dirname "$0")"
rm -f field-append-probe.zip
zip -r field-append-probe.zip manifest source components images -x '*.DS_Store'
echo "Created $(pwd)/field-append-probe.zip"
