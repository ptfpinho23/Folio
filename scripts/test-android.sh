#!/usr/bin/env bash
set -euo pipefail
package=io.github.ptfpinho23.folio
adb install ./*.apk
adb shell am start -W -n "$package/.MainActivity"
trap 'adb exec-out screencap -p > android-launch.png' EXIT
for i in {1..12}; do
  sleep 2
  if adb shell uiautomator dump /sdcard/screen.xml && adb pull /sdcard/screen.xml screen.xml; then
    if grep -Fq 'Kyoto, Japan' screen.xml; then
      echo 'The offline editor loaded the bundled notebook.'
      exit 0
    fi
  fi
done
adb logcat -d -t 200 AndroidRuntime:E chromium:E '*:S'
exit 1
