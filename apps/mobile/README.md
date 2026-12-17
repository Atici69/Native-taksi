# TAG Taksi mobile app

Native Flutter application shell for the single-app passenger/driver experience.

## Requirements
- Flutter stable (Dart SDK constraint is declared in `pubspec.yaml`).
- Android Studio / Android SDK for Android builds.
- Xcode on macOS for iOS builds.

## Run
```sh
cd apps/mobile
flutter pub get
flutter analyze
flutter test
flutter run
```

## Current implementation boundary
- Native Flutter UI; no WebView wrapper.
- Passenger/driver mode switch and initial home screens.
- Runtime Turkish, English and Arabic localization with Arabic right-to-left layout.
- Driver online/offline control is currently local UI state only.
- Map, GPS, authentication, dispatch, payments, wallet, messaging and backend are not connected yet.
- The app does not calculate or emulate a certified taximeter fare. Actual fare must come from a compliant, approved taximeter / taxi financial device integration.
