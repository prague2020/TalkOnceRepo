# TalkOnce Native App Architecture

## Overview

TalkOnce supports both web and native iOS/Android apps from a single codebase using Capacitor. This document explains the architecture and key differences between platforms.

---

## Platform Comparison

| Feature | Web App | Native iOS/Android App |
|---------|---------|------------------------|
| Entry Point | Landing page (website) | Direct to messaging |
| Wallet Storage | localStorage | Capacitor Preferences (upgradeable to Keychain) |
| Session Storage | sessionStorage | In-memory cache |
| Push Notifications | Browser notifications | APNs / FCM |
| Clipboard | Web Clipboard API | Native clipboard via WebView |
| MetaMask Payments | Supported | Not available (no browser extension) |
| Video/Voice Calls | WebRTC | WebRTC (same implementation) |
| Encryption | ML-KEM-768 + AES-256 | Same (quantum-resistant) |

---

## Key Architecture Decisions

### 1. Single Codebase, Platform Detection

We use `Capacitor.isNativePlatform()` to detect if running as a native app:

```typescript
import { isNative } from '@/lib/native';

// Native apps skip the landing page
if (isNative) {
  // Boot directly to messaging
} else {
  // Show website landing page
}
```

### 2. Storage Abstraction Layer

Three storage systems for different security levels:

| Storage Type | Use Case | Web Implementation | Native Implementation |
|--------------|----------|-------------------|----------------------|
| `KeychainStorage` | Wallet vault (encrypted private keys) | localStorage | Capacitor Preferences* |
| `SecureStorage` | User preferences, settings | localStorage | Capacitor Preferences |
| `SessionStorage` | Temporary session data | sessionStorage | In-memory Map |

*Note: KeychainStorage is designed to be upgraded to iOS Keychain / Android Keystore via a Capacitor plugin for maximum security. The wallet vault is already encrypted with the user's password, providing security even with current storage.

### 3. Wallet Service

The QP Wallet service (`qpWalletService.ts`) uses the storage abstraction:

- **Vault storage**: Uses `KeychainStorage` for the encrypted wallet blob
- **Preferences**: Uses `SecureStorage` for node URL, unlock timestamps
- **Session**: Uses `SessionStorage` for temporary unlocked state

All storage operations are async to support native platforms.

### 4. What Works on Both Platforms

| Feature | Status | Notes |
|---------|--------|-------|
| Messaging | Full Support | Same implementation |
| Video/Voice Calls | Full Support | WebRTC works in native WebView |
| Stories | Full Support | Same implementation |
| Quantum Encryption | Full Support | ML-KEM-768 + AES-256 |
| QP Wallet (basic) | Full Support | Create, unlock, send/receive |
| Image Sharing | Full Support | Same implementation |

### 5. Web-Only Features

| Feature | Reason |
|---------|--------|
| MetaMask ETH Payments | Requires browser extension |
| NFT Marketplace (MetaMask) | Requires browser extension |
| Website Landing Page | Not applicable for native |

---

## Building for iOS/Android

### Prerequisites

- **iOS**: macOS with Xcode 14+, CocoaPods, Apple Developer account
- **Android**: Android Studio with SDK 33+, Java 17+

### Build Process

```bash
# 1. Build web app
npm run build

# 2. Add native platforms (first time only)
npx cap add ios
npx cap add android

# 3. Sync web assets to native projects
npx cap sync

# 4. Open in native IDE
npx cap open ios    # or android
```

### CI/CD with Codemagic

For automated TestFlight builds without a Mac:

1. Connect GitHub repository to Codemagic
2. Configure Apple Developer credentials
3. Push to trigger automatic builds

---

## Security Architecture

### Current Implementation

1. **Wallet Encryption**: User password encrypts wallet vault using AES-256-GCM
2. **Storage**: Encrypted vault stored via `KeychainStorage` abstraction
3. **Session**: Unlocked keys held in memory, cleared on app close

### Future Enhancements (Recommended)

1. **iOS Keychain Integration**: Install `capacitor-secure-storage` plugin for true Keychain storage
2. **Android Keystore**: Use EncryptedSharedPreferences with hardware-backed keys
3. **Biometric Unlock**: Add Face ID / Touch ID for wallet unlock

### Security Levels

```
Web (localStorage) + Password Encryption = Good
Native (Preferences) + Password Encryption = Good  
Native (Keychain) + Password Encryption = Best (future)
```

---

## File Structure

```
client/src/
├── App.tsx                 # Platform-aware routing
├── lib/
│   ├── native.ts          # Platform utilities & storage abstractions
│   ├── qpWalletService.ts # Wallet service (uses storage abstractions)
│   └── evmPayments.ts     # MetaMask (web-only)
├── components/
│   └── WalletPanel.tsx    # Wallet UI (initializes storage)
└── pages/
    ├── LandingPage.tsx    # Website (web-only)
    └── Home.tsx           # Messaging (all platforms)

mobile/
├── README.md              # Native build documentation
└── setup.sh               # Setup script

capacitor.config.ts        # Capacitor configuration
```

---

## API Compatibility

All backend APIs work identically for web and native:

- REST endpoints use same authentication headers
- WebSocket connection uses same protocol
- File uploads use same object storage

---

## Testing

### Web Testing
Standard browser testing via development server.

### Native Testing
1. **iOS Simulator**: `npx cap open ios` → Run in Simulator
2. **TestFlight**: Upload build for real device testing
3. **Android Emulator**: `npx cap open android` → Run in emulator

---

## Summary

TalkOnce's native app is the same messaging experience as the web app, packaged for iOS/Android:

- **Same features**: Messaging, calls, stories, encryption
- **Same security**: Quantum-resistant end-to-end encryption
- **Platform-optimized**: Direct boot to messaging, native storage, push notifications
- **Single codebase**: Changes apply to both web and native automatically

The architecture allows for future enhancements (Keychain, biometrics) without restructuring the codebase.
