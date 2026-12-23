#!/usr/bin/env bash
# Starts an emulator, installs the debug app with tests/app-tour.js inside and takes a picture at every stop.
# Only for the Android job of .github/workflows/app.yml.
set -uo pipefail
image='system-images;android-35;google_apis;x86_64'
tools="$ANDROID_HOME/cmdline-tools/latest/bin"
app=mn.hursurh.app
# avdmanager and the emulator do not agree by themselves on where phones are kept.
export ANDROID_AVD_HOME="$HOME/.android/avd"
mkdir -p pictures "$ANDROID_AVD_HOME"
# Shown on the page of the run, where the full log needs a GitHub account.
stop() { echo "::error::$1"; adb emu kill > /dev/null 2>&1; exit 1; }

sudo chmod 666 /dev/kvm
yes | "$tools/sdkmanager" --install "$image" emulator platform-tools > /dev/null
echo no | "$tools/avdmanager" create avd --force --name phone --package "$image" --device pixel_6
"$ANDROID_HOME/emulator/emulator" -avd phone -no-window -no-audio -no-boot-anim -no-snapshot -gpu swiftshader_indirect -memory 3072 > pictures/emulator.log 2>&1 &
export PATH="$ANDROID_HOME/platform-tools:$PATH"
timeout 120 adb wait-for-device || stop "The emulator did not start: $(tail -n 5 pictures/emulator.log | tr '\n' ' ')"
for _ in $(seq 1 150); do
  [ "$(adb shell getprop sys.boot_completed 2>/dev/null | tr -d '\r')" = 1 ] && break
  sleep 2
done
installed=$(adb install -r android/app/build/outputs/apk/debug/app-debug.apk 2>&1) || stop "The app was not installed: $installed"
adb logcat -c
adb shell am start -W -n "$app/.MainActivity"

for _ in $(seq 1 240); do
  name=$(adb shell "run-as $app cat files/tour.txt 2>/dev/null" | tr -d '\r')
  case "$name" in
    '') ;;
    done*) finished=$name; break ;;
    failed*) problem=$name; break ;;
    *) echo "$name"; last=$name; adb exec-out screencap -p > "pictures/$name.png"; adb shell "run-as $app rm files/tour.txt" ;;
  esac
  sleep 1
done
# What the pages themselves reported, such as content that the security policy refused.
adb logcat -d -s Capacitor/Console:V chromium:V AndroidRuntime:E > pictures/log.txt
view=$(adb shell dumpsys package com.google.android.webview | grep -m1 -o 'versionName=[0-9.]*')
if [ -z "${finished:-}" ]; then
  adb exec-out screencap -p > pictures/stopped-here.png
  stop "The tour stopped after «${last:-the start}»: ${problem:-no answer}. $view. $(tail -n 5 pictures/log.txt | tr '\n' ' ')"
fi
refused=$(grep -E -m3 'Refused to|Content Security Policy|FATAL EXCEPTION|Uncaught' pictures/log.txt | tr '\n' ' ')
[ -z "$refused" ] || stop "The pages reported: $refused"
echo "::notice::Android 15, $view, $(ls pictures/*.png | wc -l) pictures, $finished"
adb emu kill > /dev/null 2>&1
exit 0
