#!/usr/bin/env bash
# Packs the probe into a sideloadable zip (the zip is a build artifact, do not commit it).
set -euo pipefail
cd "$(dirname "$0")"
rm -f zoomrowlist-row-layout-probe.zip
zip -r zoomrowlist-row-layout-probe.zip manifest source components -x '*.DS_Store'
echo "Created $(pwd)/zoomrowlist-row-layout-probe.zip"
