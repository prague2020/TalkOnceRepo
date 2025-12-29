# TalkOnce Native Apps (iOS & Android)

This folder contains documentation and scripts for building native iOS and Android apps using Capacitor.

## Prerequisites

### For iOS
- macOS with Xcode 14+ installed
- CocoaPods (`sudo gem install cocoapods`)
- Apple Developer account (for distribution)

### For Android
- Android Studio with SDK 33+
- Java 17+
- Android emulator or physical device

## Initial Setup

From the project root directory:

```bash
# 1. Build the web app first
npm run build

# 2. Add iOS platform (macOS only)
npx cap add ios

# 3. Add Android platform
npx cap add android

# 4. Sync web assets to native projects
npx cap sync
```

## Development Workflow

### Making Changes

1. Make changes to the React web app as usual
2. Rebuild the web app: `npm run build`
3. Sync to native: `npx cap sync`
4. Open native IDE: `npx cap open ios` or `npx cap open android`
5. Build and run from the native IDE

### Live Reload (Development)

For development with live reload, update `capacitor.config.ts`:

```typescript
server: {
  url: 'http://YOUR_LOCAL_IP:5000',
  cleartext: true,
}
```

Then run the native app - it will connect to your dev server.

## Building for Production

### iOS

```bash
# Sync latest web build
npm run build && npx cap sync ios

# Open in Xcode
npx cap open ios

# In Xcode:
# 1. Select your target device/simulator
# 2. Product > Archive (for App Store)
# 3. Distribute App > App Store Connect
```

### Android

```bash
# Sync latest web build
npm run build && npx cap sync android

# Open in Android Studio
npx cap open android

# In Android Studio:
# 1. Build > Generate Signed Bundle/APK
# 2. Choose Android App Bundle for Play Store
# 3. Sign with your keystore
```

## Native Features

### Push Notifications

iOS requires:
- Enable Push Notifications capability in Xcode
- Configure APNs key in Apple Developer portal
- Add APNs key to your backend (Firebase, etc.)

Android requires:
- Set up Firebase Cloud Messaging
- Add `google-services.json` to `android/app/`

### Secure Storage

The native app uses Capacitor Preferences for secure storage instead of localStorage.
For wallet keys, consider migrating to:
- iOS: Keychain Services
- Android: EncryptedSharedPreferences or Android Keystore

### CallKit / ConnectionService (Future)

For VoIP calls to ring when app is in background:
- iOS: Implement CallKit integration
- Android: Implement ConnectionService

## Folder Structure After Setup

```
/
├── ios/                    # iOS native project (generated)
│   └── App/
│       ├── App/
│       │   ├── Info.plist
│       │   └── ...
│       └── Podfile
├── android/                # Android native project (generated)
│   └── app/
│       ├── src/
│       └── build.gradle
├── capacitor.config.ts     # Capacitor configuration
├── mobile/
│   └── README.md           # This file
└── dist/public/            # Built web assets (synced to native)
```

## Troubleshooting

### iOS Build Fails
```bash
cd ios/App
pod install --repo-update
```

### Android Build Fails
- Ensure JAVA_HOME is set to Java 17
- Run `./gradlew clean` in android folder

### WebRTC Not Working
- Ensure camera/microphone permissions in Info.plist and AndroidManifest.xml
- Check TURN server connectivity

### Push Notifications Not Received
- Verify APNs/FCM configuration
- Check device token is being sent to server
- Test with Firebase console or similar

## App Store Submission Checklist

### iOS
- [ ] App icons (all sizes in Assets.xcassets)
- [ ] Launch screen configured
- [ ] Privacy descriptions in Info.plist
- [ ] App Transport Security configured
- [ ] Push notification entitlement
- [ ] Background modes (audio, VoIP)

### Android
- [ ] App icons (all densities)
- [ ] Adaptive icons configured
- [ ] Permissions in AndroidManifest.xml
- [ ] ProGuard rules if using minification
- [ ] Signing configuration
