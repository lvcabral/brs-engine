#!/usr/bin/env bash
# Packs the probe into a sideloadable zip.
set -euo pipefail
cd "$(dirname "$0")"
rm -f float-field-read-paths-probe.zip
zip -r float-field-read-paths-probe.zip manifest source components -x '*.DS_Store'
echo "Created $(pwd)/float-field-read-paths-probe.zip"
