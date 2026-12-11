---
name: area-android-device-loop
description: Safely build, install, drive and measure the AREA Android app on a real device or emulator with adb. Use when running the app, taking screenshots, tapping through a flow, measuring jank, or starting a local test server for apps/mobile.
---

# AREA device test and performance loop

## Safety first (non-negotiable)

The user's phone holds their private apps. A blind tap or a screenshot can land in them.

1. **Before every tap, swipe, key event or screenshot**, confirm AREA is the resumed activity: `adb -s <serial> shell dumpsys activity activities | grep -m1 topResumedActivity` must name `io.github.matt4401.area`. If not, stop and ask.
2. **Never unlock the phone**, never enter a PIN, never touch another app. If the screen is locked or another app is in front, stop and tell the user.
3. The user may be using the phone. Ask before long automated runs, and stop on request.
4. Use the serial with `-s` (several devices may be attached) via a function: `a(){ adb -s <serial> "$@"; }`. zsh does not word-split `$A`.
5. Do not paste screenshots that show anything other than AREA.

## Build and install

From `apps/mobile`:

```bash
./gradlew :app:testDebugUnitTest :app:lintDebug   # must pass
./gradlew :app:installDebug                       # to the attached device
```

Launch: `a shell am start -n io.github.matt4401.area/.MainActivity`.

## Local test server

The app needs a server answering `GET /api/ping` with `{"status":"ok"}`. Write a throwaway script in the scratchpad (not the repo) that serves ports 8099 (ok, with `"version":"1.4.2"`), 8097 (another version) and 8098 (`{"hello":"world"}`, to exercise "not an AREA server"). Run it with `run_in_background` and stop it by its PID (`pkill -f` can match its own shell). Reach the host from the device with `a reverse tcp:8099 tcp:8099`; debug builds accept cleartext `http://localhost:8099`. Remove forwards when done: `a reverse --remove-all`. Only stop servers you started.

## Measuring jank

Never claim "smooth", "fixed" or "no lag" without numbers.

```bash
a shell dumpsys gfxinfo io.github.matt4401.area reset
# perform the interaction (checked tap, see Safety)
a shell dumpsys gfxinfo io.github.matt4401.area | grep -E "Total frames|Janky frames|50th|90th|95th|99th"
```

- Compare before and after on the same interaction, same device, a few runs.
- 0 frames means the tap missed the target; fix the coordinates (`a shell uiautomator dump` to find bounds), do not report it as good.
- Debug builds are slower than release. A single 40-50 ms frame when a new page is first composed is expected in debug; state the build type when reporting. For real numbers, measure a release-like build or a baseline profile.
- Animation-heavy changes: apply `android-compose-performance` and the rules in `area-android-compose-motion`.

## Reporting

In the PR test plan list what ran on a device (model, folded or unfolded, build type) and what did not (TalkBack, dark, FR, release). Do not claim a check that was not run.
