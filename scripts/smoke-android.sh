#!/usr/bin/env bash
# Installs the release app on the emulator, checks that its first screen shows, that Back leaves it running, and that it
# says so when the server cannot be reached. Run by .github/workflows/mobile.yml with the server on port 3000.
set -uo pipefail
APK=android/app/build/outputs/apk/release/app-release.apk
fail() { echo "::error::$1"; adb exec-out screencap -p > android-failed.png; log; exit 1; }
log() { adb logcat -d | grep -iE "Capacitor|chromium|AndroidRuntime" | tail -200 > android-log.txt || true; }
start() { adb shell am start -W -n "$APP_ID/com.robanka.wavelength.MainActivity"; }
# Whether some words are on the screen, trying for up to a minute.
shows() {
  for _ in $(seq 1 12); do
    adb shell uiautomator dump /sdcard/ui.xml >/dev/null 2>&1
    adb shell cat /sdcard/ui.xml 2>/dev/null | grep -qi "$1" && return 0
    sleep 4
  done
  return 1
}

adb reverse tcp:3000 tcp:3000
adb install -r "$APK"
start | tee android-start.txt
shows "what.*your name" || fail "The Android app never showed its first screen"
adb exec-out screencap -p > android-screenshot.png
MEMORY=$(adb shell dumpsys meminfo "$APP_ID" | grep -m1 -oE 'TOTAL PSS: +[0-9]+' | grep -oE '[0-9]+')
adb shell input keyevent KEYCODE_BACK
sleep 2
adb shell pidof "$APP_ID" || fail "Back closed the Android app instead of leaving it"

# No connection: a message and not a frozen start screen.
adb shell am force-stop "$APP_ID"
adb reverse --remove-all
start > /dev/null
shows "reach Wavelength" || fail "The Android app does not say when it cannot reach the server"
adb exec-out screencap -p > android-offline.png
adb reverse tcp:3000 tcp:3000
log
START=$(grep -oE 'TotalTime: *[0-9]+' android-start.txt | grep -oE '[0-9]+')
echo "::notice::Android first start ${START} ms, release APK $(du -k "$APK" | cut -f1) KB, memory ${MEMORY} KB, first screen, Back and offline screen work"
