#!/usr/bin/env bash
# Generate a one-use localhost certificate for a debug-only build on a clean runner.
set -euo pipefail
tmp=$(mktemp -d)
export TEST_CERT="$tmp/localhost.crt" TEST_KEY="$tmp/localhost.key"
debug=android/app/src/debug
test ! -e "$debug/AndroidManifest.xml"
mkdir -p "$debug/res/raw" "$debug/res/xml"
trap 'rm -f "$TEST_CERT" "$TEST_KEY" "$debug/AndroidManifest.xml" "$debug/res/raw/localhost.crt" "$debug/res/xml/local_test.xml"; rmdir "$tmp"' EXIT
openssl req -x509 -nodes -days 1 -newkey rsa:2048 -subj '/CN=localhost' \
  -addext 'subjectAltName=DNS:localhost' -keyout "$TEST_KEY" -out "$TEST_CERT" 2>/dev/null
cp "$TEST_CERT" "$debug/res/raw/localhost.crt"
cat > "$debug/AndroidManifest.xml" <<'XML'
<manifest xmlns:android="http://schemas.android.com/apk/res/android">
    <application android:networkSecurityConfig="@xml/local_test" />
</manifest>
XML
cat > "$debug/res/xml/local_test.xml" <<'XML'
<network-security-config>
    <domain-config>
        <domain>localhost</domain>
        <trust-anchors><certificates src="@raw/localhost" /></trust-anchors>
    </domain-config>
</network-security-config>
XML
gradle -p android :app:assembleDebug
adb install android/app/build/outputs/apk/debug/app-debug.apk
node scripts/android/test-session.mjs
