# AnonChat - Anonymous Messaging & Payment Platform

## Overview
AnonChat is a secure, anonymous messaging platform designed to compete with Telegram and Signal, offering quantum-resistant end-to-end encryption (ML-KEM-768 + AES-256) and zero personal data collection. It supports real-time messaging, image sharing, WebRTC video/voice calling, Stories, ephemeral messages, an NFT marketplace for profile pictures, and an integrated QP cryptocurrency wallet. Users can choose between anonymous usage or email-based accounts, with all messages automatically disappearing after three days for guaranteed privacy. The platform aims to be the leading privacy-first communication solution.

## User Preferences
Preferred communication style: Simple, everyday language.

## System Architecture

### Frontend Architecture
The frontend is built with React 18 and TypeScript, using Vite for fast development. It employs Wouter for routing and React Query for server state management. UI components are built using `shadcn/ui` (Radix UI primitives) and styled with Tailwind CSS, following a "New York" design variant with dark mode emphasis, inspired by Discord and Telegram. State management primarily relies on React hooks and React Query, with anonymous user identity stored in `localStorage`. Authentication supports both anonymous client-side generated identities and email/password accounts, with a custom `x-user-id` header for API requests.

### Backend Architecture
The backend uses Express.js for REST APIs and `ws` for WebSocket real-time communication, all in TypeScript. It follows a RESTful API design with WebSocket events for real-time features like typing indicators and new messages. The database layer uses Drizzle ORM with a repository pattern for type-safe interactions and schema validation via Zod. Real-time communication manages connections in-memory and broadcasts events. File uploads are handled via client-to-storage direct uploads to Google Cloud Storage (Replit Object Storage sidecar).

### Data Model
Key entities include Users (with optional email, anonymity flag, VIP status, NFT avatar), Conversations, Messages (with ephemeral options, reply threading, reactions, editing), Stories, Story Views, Payments (QP transfers), Friend Requests, NFT Profile Pictures, User NFT Ownership, QP Withdrawals, and Group Encryption Keys. Relationships link messages to conversations and senders, and payments to sender/recipient. Schema validation is performed using Zod generated from Drizzle tables.

### Security Features
- **Rate Limiting**: Login (10 req/15min) and signup (5 req/15min) are rate-limited per IP using in-memory counters
- **Password Requirements**: Minimum 8 characters with at least one letter and one number enforced at signup
- **Public Key Ownership**: Users can only update their own ML-KEM public key (ownership enforced on the server)
- **TURN Credentials Auth**: TURN/ICE server credentials require an authenticated session
- **Block Checks**: Friend requests and DM messages blocked if either party has blocked the other
- **Wallet Transactions**: QP transfers use atomic DB transactions to prevent race conditions and double-spending
- **WebSocket Delivery**: Messages always attempted for delivery to all authenticated users with open WebSocket connections
- **Group Key Exchange**: ML-KEM-768 encrypted group key per member stored in `group_keys` table; three API endpoints for distributing and retrieving encrypted keys
- **Anonymous Cleanup**: Efficient SQL query targets only inactive anonymous users instead of loading all users

### QP Wallet — Node Integration
- **Correct Node**: `https://qqp.io:8080` (was `qpnode.quantumpoints.io` — fixed)
- **Nonces**: Millisecond timestamps (`Date.now()`), not fetched from node
- **Recent Txs**: Primary `/tx/byAddress?address=&limit=N`; fallback `/recent?limit=N` with client-side filter
- **Shard Registration**: `POST /k2/setShard` with first 32 hex chars of full shard; checked via `/k2/hasShard` before each operation
- **Peer Payments**: PaymentModal sends real on-chain QP transactions via `signTx` + `broadcastTx` (Ed25519 signed, shard verified, submitted to `/submitTransaction`). No in-app balance is used. Recipient's QP address looked up via `GET /api/user/:userId/qp-address`. Address registered on server via `POST /api/user/qp-address` whenever wallet is created or unlocked.
- **QP Address Storage**: `users.qp_address` column stores each user's Ed25519 public key hex (their on-chain QP address)
- **DEX Trading** (`client/src/lib/qpWalletService.ts`):
  - `dexQuote(side, token, qty)` — GET `/dex/quote` with address/side/token/qty params
  - `dexBuyExecute(token, qty, nonce)` — sign canonical DEX string; POST `/dex/execute`
  - `dexSellExecute(token, qty, nonce)` — sign DEX string + build/sign chain tx to hot wallet; POST `/dex/execute` with `tx` + `shard`
  - `fetchDexLastPrice()`, `fetchDexTrades(limit)`, `fetchDexHotInfo()` — market data endpoints
  - DEX trading UI tab added to WalletPanel (Buy/Sell toggle, token selector, quote, execute, market stats, recent trades)

### Privacy-Focused Advertising System
TalkOnce implements a privacy-first advertising system where:
- **On-Device Analysis**: Messages are analyzed locally using `client/src/lib/interestClassifier.ts` - message content NEVER leaves the device
- **Topic Interest Counts**: Only anonymized topic IDs and interest counts are sent to the server (e.g., "User interested in Technology: 5 points")
- **Interest Score Threshold**: Ads only shown when `interestCount / sessionCount >= 0.1` (10% threshold)
- **12 Commercial Topics**: Technology, Finance, Gaming, Fashion, Health, Travel, Food, Education, Entertainment, Real Estate, Automotive, Beauty
- **Advertiser Portal**: `/advertiser` route for campaign creation, Stripe/QP payments, analytics dashboard
- **Ad-Free Option**: VIP users and ad-free subscribers never see ads

**Key Advertising Files**:
- `client/src/lib/interestClassifier.ts` - Local topic classification (keywords-based)
- `client/src/components/AdBanner.tsx` - Ad display component
- `client/src/pages/AdvertiserPortal.tsx` - Campaign management UI
- `client/src/pages/AdvertisingInfo.tsx` - Privacy explanation page
- Database tables: `ad_topics`, `user_interests`, `user_sessions`, `advertisers`, `ad_campaigns`, `ad_impressions`, `ad_payments`, `user_ad_preferences`

### Native Mobile Apps (Capacitor)
AnonChat supports native iOS and Android apps by wrapping the React web app using Capacitor. The architecture uses a single codebase with platform-aware implementations:

**Platform Detection**: Uses `Capacitor.isNativePlatform()` to detect native vs web at runtime. Native apps skip the landing page and boot directly to the messaging interface (like WhatsApp/Telegram).

**Storage Abstraction Layer** (`client/src/lib/native.ts`):
- `KeychainStorage`: For sensitive wallet vault data (uses localStorage on web, Capacitor Preferences on native - upgradeable to iOS Keychain)
- `SecureStorage`: For user preferences (localStorage on web, Capacitor Preferences on native)  
- `SessionStorage`: For temporary session data (sessionStorage on web, in-memory Map on native)
- `NativeClipboard`: Cross-platform clipboard support

**Web-Only Features**: MetaMask ETH payments (requires browser extension)

**Key Files**:
- `client/src/lib/native.ts` - Platform utilities and storage abstractions
- `client/src/lib/qpWalletService.ts` - Wallet service using storage abstractions
- `docs/NATIVE_APP_ARCHITECTURE.md` - Comprehensive architecture documentation
- `capacitor.config.ts` - Capacitor configuration

## External Dependencies

**Database**
- **Neon Serverless PostgreSQL**: Primary database, using Drizzle ORM and `@neondatabase/serverless` for connection pooling.

**Object Storage**
- **Google Cloud Storage**: For image storage, accessed via the Replit Object Storage sidecar service (`127.0.0.1:1106`).

**Payment Processing**
- **Stripe**: For payment intent creation and processing, utilizing `@stripe/stripe-js` and `@stripe/react-stripe-js` on the client.

**WebSocket Communication**
- **ws library**: Native Node.js WebSocket implementation for real-time bidirectional communication.

**Quantum-Resistant Encryption**
- **@noble/post-quantum**: Pure JavaScript implementation of NIST-standardized ML-KEM-768 (CRYSTALS-Kyber) for quantum-resistant key exchange, combined with AES-256 for symmetric message encryption. Public keys are stored in the database, private keys in browser `localStorage`.

**Development Tools**
- **Replit-specific plugins**: For enhanced development experience.
- **TypeScript**: Strict mode enabled with path aliases.
- **ESBuild**: For production server bundling.