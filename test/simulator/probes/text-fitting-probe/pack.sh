#!/usr/bin/env bash
# Packs the probe into a sideloadable zip (the zip is a build artifact, do not commit it).
set -euo pipefail
cd "$(dirname "$0")"
rm -f text-fitting-probe.zip
zip -r text-fitting-probe.zip manifest source components -x '*.DS_Store'
echo "Created $(pwd)/text-fitting-probe.zip"
