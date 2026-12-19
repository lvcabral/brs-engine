#!/usr/bin/env bash
# Packs the probe into a sideloadable zip.
set -euo pipefail
cd "$(dirname "$0")"
rm -f component-m-probe.zip
zip -qr component-m-probe.zip manifest source components -x '*.DS_Store'
echo "Created $(pwd)/component-m-probe.zip"
