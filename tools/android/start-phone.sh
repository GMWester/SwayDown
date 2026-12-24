#!/bin/bash
# start-phone.sh IMAGE: makes a virtual phone from one of Google's system images, starts it and
# waits until it is ready. For Linux with KVM. PHONE_GPU is the program that plays its graphics card. With
# the usual one, swiftshader, newer phones get stuck now and then, and everything on them. PHONE_DISPLAY
# is the display's width, height and density, such as "540 1170 220": as large as usual in the hand, but
# with a quarter of the dots to draw.
set -euo pipefail
image=$1
sdk=$ANDROID_HOME/cmdline-tools/latest/bin
export PATH=$ANDROID_HOME/platform-tools:$PATH
# The tool that makes the phone and the one that starts it look in different places otherwise.
export ANDROID_AVD_HOME=${ANDROID_AVD_HOME:-$HOME/.android/avd}
mkdir -p "$ANDROID_AVD_HOME"

# GitHub's machines have KVM, but not for everybody.
[ -w /dev/kvm ] || sudo chmod 666 /dev/kvm

"$sdk/sdkmanager" emulator platform-tools "$image" > /dev/null
echo no | "$sdk/avdmanager" create avd --force --name tests --package "$image" --device pixel_5 > /dev/null
if [ -n "${PHONE_DISPLAY:-}" ]; then
  read -r width height density <<< "$PHONE_DISPLAY"
  config=$ANDROID_AVD_HOME/tests.avd/config.ini
  sed -i '/^hw\.lcd\.\|^skin\./d' "$config"
  printf 'hw.lcd.width=%s\nhw.lcd.height=%s\nhw.lcd.density=%s\nskin.name=%sx%s\nskin.path=_no_skin\n' "$width" "$height" "$density" "$width" "$height" >> "$config"
fi
nohup "$ANDROID_HOME/emulator/emulator" -avd tests -no-window -no-audio -no-boot-anim -no-snapshot -no-metrics \
  -gpu "${PHONE_GPU:-swangle}" -memory 4096 -cores 4 ${EMULATOR_OPTIONS:-} > emulator.log 2>&1 &

timeout 60 adb wait-for-device || { tail -20 emulator.log; exit 1; }
for _ in $(seq 150); do
  if [ "$(adb shell getprop sys.boot_completed 2> /dev/null | tr -d '\r')" = 1 ]; then
    # Nothing on the phone itself should move while a test looks at it, and nothing that crashes
    # there should put a window in front of it.
    adb shell 'settings put global hide_error_dialogs 1; svc bluetooth disable; settings put global window_animation_scale 0; settings put global transition_animation_scale 0; settings put global animator_duration_scale 0; settings put system screen_off_timeout 1800000; svc power stayon true'
    echo "Ready after $SECONDS s: Android $(adb shell getprop ro.build.version.release)"
    exit 0
  fi
  sleep 2
done
tail -20 emulator.log
exit 1
