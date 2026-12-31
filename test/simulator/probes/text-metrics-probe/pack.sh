#!/usr/bin/env bash
# Packs the probe into a sideloadable zip (a build artifact, do not commit it).
# The app fonts are taken from the engine's own font folders, so they are not duplicated here.
set -euo pipefail
cd "$(dirname "$0")"
SRC="${BRS_SRC:-../../../../src}"
rm -rf build text-metrics-probe.zip
mkdir -p build/fonts
cp -R manifest source components build/
cp "$SRC/core/common/fonts/Roboto-Regular.ttf" "$SRC/core/common/fonts/DejaVuSansCondensed.ttf" \
    "$SRC/core/common/fonts/KomikaText-Regular.ttf" "$SRC/core/common/fonts/SF_Cartoonist_Hand.ttf" \
    "$SRC/extensions/scenegraph/common/fonts/Metropolis-Regular.ttf" build/fonts/
cp "$SRC/core/common/fonts/Colon W01 Regular.ttf" build/fonts/Colon-W01-Regular.ttf
(cd build && zip -qr ../text-metrics-probe.zip . -x '*.DS_Store')
rm -rf build
echo "Created $(pwd)/text-metrics-probe.zip"
