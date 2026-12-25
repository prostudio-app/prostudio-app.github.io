# Android and iOS apps

The web app is wrapped with Capacitor 8 (MIT). `android/` and `ios/` are the generated native
projects; they load the same `dist/` build, so templates, the engine and the timeline JSON are
shared with the web version.

## Update the native projects after a web change

```
npm run build
npx cap sync
```

## Android (any OS)

Needs JDK 17+ and the Android SDK (Android Studio installs both, ~8 GB).

```
npx cap open android        # opens Android Studio; Run ▶ installs on a phone
# or from the command line:
cd android && ./gradlew assembleDebug    # app/build/outputs/apk/debug/app-debug.apk
```

Play Store: a one-time $25 developer account; new personal accounts must run a closed test
with 12 testers for 14 days before production.

## iOS (needs a Mac with Xcode)

```
npx cap open ios            # opens Xcode; pick your iPhone and press Run
```

A free Apple ID installs on your own iPhone for 7 days at a time; the App Store needs the
Apple Developer Program ($99/year). Until then, the web app installs from Safari with
"Add to Home Screen" and works offline.

## Status

Projects generated and committed. Not built on this machine: it has no Android SDK and no Mac.
