Fix and update my GitHub repository `anildada735-a11y/rosi-ai-voice-assistant` for the ROSI Android voice assistant (Capacitor + React/TypeScript `src/App.tsx` + Java, package `com.rosi.voiceassistant`, target Android 14+) so that GitHub Actions compiles cleanly and builds a working `app-debug.apk`.

1. Fix `MicForegroundService` compilation (`cannot find symbol: class MicForegroundService`):
   - Create/ensure `MicForegroundService.java` exists at `android/app/src/main/java/com/rosi/voiceassistant/MicForegroundService.java` with `package com.rosi.voiceassistant;`.
   - In `.github/workflows/` (where `Inject permissions, native bridge...` runs), add a step right before Gradle builds that copies root `MicForegroundService.java` into `android/app/src/main/java/com/rosi/voiceassistant/MicForegroundService.java` (or generates it if missing) with valid YAML indentation.
   - Include a notification channel, `START_STICKY`, and `ServiceInfo.FOREGROUND_SERVICE_TYPE_MICROPHONE` on Android Q+.

2. Update `RosiNativePlugin.java` (`package com.rosi.voiceassistant`):
   - Keep `@CapacitorPlugin(name = "RosiNative")` with `startMicService` and `stopMicService` wired to `MicForegroundService` and `RECORD_AUDIO` permission handling.
   - Update speech prompt text from Arushi to `ROSI`.
   - Keep `openWhatsApp`, `openApp` (`com.whatsapp`, `com.whatsapp.w4b`, `com.google.android.youtube`, `com.instagram.android`), `openUrl` (HTTPS only), `makeCall`, and `callContact` / `resolveContactSearchAndDial` returning `called`, `multiple`, `not_found`, or `permission_denied`.

3. Verify `AndroidManifest.xml`:
   - Set `android:label="ROSI"` and keep the `MAIN` + `LAUNCHER` intent filter on `MainActivity`.
   - Declare `MicForegroundService` with `android:foregroundServiceType="microphone"` and `android:exported="false"`.
   - Keep `RECORD_AUDIO`, `FOREGROUND_SERVICE`, `FOREGROUND_SERVICE_MICROPHONE`, `READ_CONTACTS`, and `INTERNET` permissions.

4. Verify `src/App.tsx` bridge usage:
   - Call `RosiNative.startMicService()` on `LISTENING` and `RosiNative.stopMicService()` on `STOP`, ensure `getUserMedia({ audio: true })` / live audio session handling works cleanly, and do not leave stray text like `df` in `Custom Realistic Photo URL`.
