#!/usr/bin/env bash
# Starts an emulator, installs the debug app with tests/app-tour.js inside and takes a picture at every stop.
# Only for the Android job of .github/workflows/app.yml.
set -uo pipefail
image='system-images;android-35;google_apis;x86_64'
tools="$ANDROID_HOME/cmdline-tools/latest/bin"
app=mn.hursurh.app
mkdir -p pictures

sudo chmod 666 /dev/kvm
yes | "$tools/sdkmanager" --install "$image" emulator platform-tools > /dev/null
echo no | "$tools/avdmanager" create avd --force --name phone --package "$image" --device pixel_6
"$ANDROID_HOME/emulator/emulator" -avd phone -no-window -no-audio -no-boot-anim -no-snapshot -gpu swiftshader_indirect -memory 3072 > pictures/emulator.log 2>&1 &
export PATH="$ANDROID_HOME/platform-tools:$PATH"
timeout 60 adb wait-for-device
for _ in $(seq 1 150); do
  [ "$(adb shell getprop sys.boot_completed 2>/dev/null | tr -d '\r')" = 1 ] && break
  sleep 2
done
adb install -r android/app/build/outputs/apk/debug/app-debug.apk || exit 1
adb logcat -c
adb shell am start -W -n "$app/.MainActivity"

for _ in $(seq 1 240); do
  name=$(adb shell "run-as $app cat files/tour.txt 2>/dev/null" | tr -d '\r')
  case "$name" in
    '') ;;
    done) echo 'The tour is complete.'; result=0; break ;;
    failed*) echo "$name"; result=1; break ;;
    *) echo "$name"; adb exec-out screencap -p > "pictures/$name.png"; adb shell "run-as $app rm files/tour.txt" ;;
  esac
  sleep 1
done
if [ "${result:-1}" != 0 ]; then adb exec-out screencap -p > pictures/stopped-here.png; fi
adb shell dumpsys package com.google.android.webview | grep -m1 versionName
# What the pages themselves reported, such as content that the security policy refused.
adb logcat -d -s Capacitor/Console:V chromium:V AndroidRuntime:E > pictures/log.txt
if grep -E 'Refused to|Content Security Policy|FATAL EXCEPTION|Uncaught' pictures/log.txt; then result=1; fi
adb emu kill > /dev/null || true
exit "${result:-1}"
