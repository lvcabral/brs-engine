#!/usr/bin/env bash
# Packs the probe into a sideloadable zip.
set -euo pipefail
cd "$(dirname "$0")"
rm -f field-coercion-probe.zip
zip -r field-coercion-probe.zip manifest source components images -x '*.DS_Store'
echo "Created $(pwd)/field-coercion-probe.zip"
