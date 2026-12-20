#!/usr/bin/env bash
# Run from the project root after assembling the Android release.
set -euo pipefail
signing="${FOLIO_SIGNING_DIR:-$HOME/.local/share/folio/signing}"
tools="${ANDROID_HOME:?Set ANDROID_HOME}/build-tools/36.0.0"
mkdir -p release
out="release/Folio-$(node -p "require('./package.json').version")-android.apk"
"$tools/apksigner" sign --ks "$signing/folio.p12" --ks-key-alias folio \
  --ks-pass "file:$signing/password" --v4-signing-enabled false --out "$out" \
  android/app/build/outputs/apk/release/app-release-unsigned.apk
"$tools/apksigner" verify --verbose --print-certs "$out"
