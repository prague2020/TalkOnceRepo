# TalkOnce — Version 2 (Roadmap)

## Push Notifications & Background Calls

### Message Notifications (when app is closed)
- Store APNs device token in database (already obtained on launch, not yet saved)
- Server sends APNs push when a message is received and recipient is offline
- Notification shows sender name and message preview (or "New message" if encrypted)
- Tapping notification opens the relevant conversation
- Requires: Apple APNs Auth Key (p8) from Apple Developer account

### Incoming Call Screen (WhatsApp-style)
- VoIP Push Notifications via Apple PushKit — triggers native call UI even when app is closed
- CallKit integration — shows full-screen native incoming call UI with Answer/Decline
- Requires: separate VoIP Services certificate from Apple Developer
- Requires: native Capacitor plugin for PushKit + CallKit bridge
- Server sends VoIP push when a call is initiated to an offline user

---

## Android App
- Google Play Store submission
- Android-specific build pipeline already partially configured in CodeMagic
- Test on a range of Android devices
- Android notification channels for messages and calls
- Firebase Cloud Messaging (FCM) for Android push notifications

---

## Messaging Enhancements
- **Disappearing messages timer** — per-conversation setting (24h, 7d, 30d) like WhatsApp
- **Message forwarding** — share a message to another conversation
- **Pinned messages** — pin important messages in a conversation
- **Polls** — create polls in group chats
- **Stickers / GIFs** — built-in sticker packs and GIF search
- **Link previews** — auto-generate preview cards for URLs
- **Message scheduling** — schedule a message to send later
- **Contact sharing** — share another user's profile card

---

## Calls & Media
- **Group video calls** — multi-party WebRTC (currently 1-to-1 only)
- **Screen sharing** — share screen during a call
- **Background blur** — AI-powered camera background during video calls
- **In-call chat** — send messages without ending the call
- **Call recording** — optional, with consent indicator

---

## Privacy & Security
- **Two-factor authentication (2FA)** — TOTP authenticator app support
- **Passphrase-protected account export** — backup identity across devices
- **Device management** — see and revoke active sessions
- **Screenshot prevention** — flag conversations as screenshot-protected
- **Sealed sender** — hide sender metadata (like Signal)
- **Disappearing keys** — rotate encryption keys periodically

---

## Wallet & Payments
- **In-app QP purchases** — buy QP directly with card via Stripe
- **QP withdrawal to external wallet** — withdraw to any Ed25519 address
- **Payment requests** — request QP from a friend with a reason
- **Transaction notifications** — push notification when QP received
- **Wallet backup / restore** — encrypted export to iCloud/Files
- **Multi-asset support** — additional tokens beyond QP on the DEX

---

## Social & Discovery
- **Stories improvements** — video stories, story replies, story highlights
- **User search** — find users by display name (opt-in, privacy preserving)
- **QR code sharing** — scan to add a friend (like WhatsApp/Telegram)
- **Verified badges** — for notable accounts
- **Public channels** — broadcast-only channels (Telegram-style)
- **Bots / automation API** — allow third-party bots in groups

---

## NFT & Creator Economy
- **NFT minting** — create and list your own NFT profile pictures
- **Royalties** — earn QP when your NFT is resold
- **NFT gifting** — send NFTs to friends
- **Animated NFTs** — support for video/animated profile pictures
- **Creator tipping** — tip creators directly with QP

---

## Advertiser Platform
- **Self-serve ad dashboard** — expanded analytics, A/B testing
- **Audience segments** — target by anonymised interest groups
- **Ad formats** — sponsored stories, sponsored messages (opt-in)
- **Revenue share** — share ad revenue with users who opt in

---

## Platform & Infrastructure
- **iPad support** — optimised tablet layout
- **macOS (Catalyst)** — desktop app from the same codebase
- **Web app improvements** — PWA (installable from browser)
- **Multi-device sync** — same account on multiple devices simultaneously
- **Server-side message delivery receipts** — guaranteed delivery tracking
- **Message queue** — store messages for offline users, deliver on reconnect
- **Media compression** — auto-compress images/videos before upload
- **CDN for media** — faster image loading globally

---

## App Store & Growth
- **App Store rating prompt** — ask satisfied users to rate
- **Referral system** — earn QP for referring new users
- **Onboarding flow** — guided first-time experience
- **App Store localisation** — metadata and screenshots in multiple languages
- **Accessibility** — VoiceOver support, dynamic type, high contrast mode

---

## Priority Order (Suggested)
1. Message push notifications (unblocks core utility)
2. Incoming call screen / VoIP push (major differentiator)
3. Android release
4. Group video calls
5. Disappearing messages timer (per conversation)
6. QR code friend adding
7. Multi-device sync
8. iPad / macOS
