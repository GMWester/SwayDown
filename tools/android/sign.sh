#!/usr/bin/env bash
# Signs the real app with the owner's key, which tools/android/make-key.html makes and GitHub keeps as a secret.
#
#   SWAYDOWN_KEY=... tools/android/sign.sh <unsigned.apk> <signed.apk>
set -euo pipefail
: "${SWAYDOWN_KEY:?The real app needs its key. tools/android/make-key.html makes one}"
work=$(mktemp -d)
trap 'rm -rf "$work"' EXIT
chmod 700 "$work"
printf %s "${SWAYDOWN_KEY%%.*}" | base64 -d >"$work/key"
printf %s "${SWAYDOWN_KEY##*.}" | base64 -d >"$work/certificate"
tools=$(find "$ANDROID_HOME/build-tools" -mindepth 1 -maxdepth 1 | sort -V | tail -1)
"$tools/apksigner" sign --key "$work/key" --cert "$work/certificate" --out "$2" "$1"
# Whoever has installed it can compare this with the next version's. It is no secret.
"$tools/apksigner" verify --print-certs "$2" | grep 'SHA-256' | head -1
