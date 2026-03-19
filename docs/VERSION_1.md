# TalkOnce — Version 1 (Current)

## What It Is
TalkOnce is a secure, anonymous messaging platform for iOS. No phone number, no personal data required. Messages auto-delete after 3 days. Quantum-resistant encryption throughout.

---

## Core Messaging Features
- **Anonymous login** — one tap, no account needed; identity stored locally on device
- **Email/password accounts** — optional persistent account with signup
- **Real-time messaging** via WebSocket (instant delivery across all open connections)
- **Group conversations** — create groups, add members, group avatars
- **Friend requests** — send/accept/decline, block users
- **Message reactions** — long-press to react
- **Reply threading** — reply to specific messages with preview
- **Message editing** — edit sent messages (edit history tracked)
- **Ephemeral messages** — self-destructing messages, timer set per message
- **Voice messages** — record and send audio directly in chat
- **Image sharing** — camera roll or camera, uploaded to cloud storage
- **File attachments** — send non-image files (documents, PDFs, etc.)
- **Message search** — search within a conversation
- **Read receipts** — configurable per user
- **Online/offline status** — real-time presence indicators
- **Typing indicators** — live typing status

---

## Encryption & Security
- **ML-KEM-768 (CRYSTALS-Kyber)** quantum-resistant key exchange — NIST standardised
- **AES-256** symmetric encryption for message content
- **End-to-end encrypted** — server never sees plaintext messages
- **Public keys** stored in database; private keys stored only on device (localStorage/Keychain)
- **Group encryption** — per-member encrypted group key exchange via dedicated API
- **Password requirements** — minimum 8 characters, at least one letter and one number
- **Rate limiting** — login (10 req/15 min), signup (5 req/15 min) per IP
- **Public key ownership** — users can only update their own ML-KEM key
- **Block system** — blocks prevent messages and friend requests from either party
- **Wallet atomic transactions** — DB transactions prevent double-spending race conditions
- **Anonymous cleanup** — efficient SQL query removes inactive anonymous users on schedule

---

## Video & Voice Calls
- **WebRTC peer-to-peer calls** — video and voice (1-to-1 and group)
- **Group video/voice calls** — multi-party WebRTC calls in group conversations
- **TURN server** (Metered) for NAT traversal — credentials authenticated server-side
- **In-call controls** — mute, camera toggle, end call
- **Call notifications** — in-app alerts when call arrives (app must be open)

---

## Stories
- **24-hour stories** — post images or text visible to friends
- **Story views** — see who viewed your story
- **Story ring** on avatar in conversation list

---

## QP Cryptocurrency Wallet
- **Ed25519 keypair** — generated on device, private key encrypted with passphrase
- **On-chain QP transactions** — real blockchain via `https://qqp.io:8080`
- **Send QP to any user** — looks up recipient's QP address, signs and broadcasts transaction
- **Wallet balance** — fetched live from QP node
- **Transaction history** — recent transactions fetched from node
- **Shard registration** — shard verified before every operation
- **DEX trading** — Buy/Sell tokens via the QP decentralised exchange
  - Live quote before execution
  - Market stats and recent trade history
- **QP address storage** — user's Ed25519 public key stored in database for peer payments

---

## NFT Marketplace
- **NFT profile pictures** — browse and equip NFTs as avatar
- **NFT rarity tiers** — Common, Rare, Epic, Legendary
- **Purchase NFTs** — via QP or Stripe
- **Equipped NFT** displays as profile picture across the app

---

## Privacy-First Advertising
- **On-device interest analysis** — message content never leaves the device
- **12 topic categories** — Technology, Finance, Gaming, Fashion, Health, Travel, Food, Education, Entertainment, Real Estate, Automotive, Beauty
- **10% threshold** — ads only shown when interest score is meaningful
- **Advertiser portal** — campaign creation, Stripe/QP payment, analytics
- **Ad-free option** — VIP users and subscribers never see ads
- **Privacy info page** — explains exactly how the ad system works

---

## Native iOS App (Capacitor)
- **Capacitor wrapper** — React web app wrapped as native iOS app
- **Platform detection** — anonymous session, wallet vault use native storage on device
- **Storage abstraction** — KeychainStorage, SecureStorage, SessionStorage layers
- **Native clipboard** — copy wallet addresses etc. natively
- **Push notifications** — registered with APNs on launch (token obtained, not yet used server-side)
- **Splash screen** — branded dark screen (2732×2732 PNG, #131619 background, centred logo)
- **Status bar** — light icons, overlays WebView edge-to-edge
- **Safe area handling** — CSS `env(safe-area-inset-top/bottom)` with `contentInset: never`

---

## App Store / iOS Build
- **Bundle ID**: `com.talkonce.app`
- **Version**: 1.0.7
- **Minimum iOS**: 15.0
- **iPhone only** — TARGETED_DEVICE_FAMILY = 1
- **Portrait orientation locked**
- **Xcode 16.2** pinned in CodeMagic
- **CodeMagic CI/CD** — auto-builds and uploads to TestFlight on every push to `main`
- **Auto build number** — set from CodeMagic's `$BUILD_NUMBER` via `agvtool` (no manual bumping)
- **ITSAppUsesNonExemptEncryption = false** — export compliance declared in Info.plist
- **Provisioning** — App Store distribution, automatic code signing
- **TestFlight** — submitted for beta review

---

## UI / Design
- **Dark theme** — Discord/Telegram inspired, dark by default
- **Sidebar navigation** — conversation list with Chats / Friends tabs
- **Safe area aware** — sidebar header clears iOS status bar
- **Icon sizes** — all sidebar header icons h-6 w-6
- **E2EE indicator** — small lock icon only (no text label)
- **Message input** — wide, tall textarea; image attach icon; voice record/send button
- **Avatar system** — colour initials fallback, NFT image overlay
- **Capacitor keyboard** — resize: none (app handles layout itself)

---

## Infrastructure
- **Backend**: Express.js + TypeScript
- **Database**: PostgreSQL via Drizzle ORM (Neon serverless)
- **Object storage**: Google Cloud Storage via Replit Object Storage sidecar
- **WebSocket**: `ws` library, multi-connection per user (Map → Set)
- **Payment processing**: Stripe (subscriptions, ad payments, NFT purchases)
- **Hosting**: Replit (development), talkonce.io (production)
