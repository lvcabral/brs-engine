#!/usr/bin/env bash
# Packs the probe into a sideloadable zip.
set -euo pipefail
cd "$(dirname "$0")"
rm -f invalid-field-probe.zip
zip -r invalid-field-probe.zip manifest source components images -x '*.DS_Store'
echo "Created $(pwd)/invalid-field-probe.zip"
