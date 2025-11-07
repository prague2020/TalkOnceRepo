# AnonChat - Anonymous Messaging & Payment Platform

## Overview

AnonChat is the world's most secure anonymous messaging platform with true privacy. Built to compete with Telegram and Signal but better - featuring quantum-resistant end-to-end encryption (ML-KEM-768 + AES-256), zero personal data collection, and crypto-native payments. The platform supports real-time messaging, instant image sharing, WebRTC video/voice calling, Stories (like Telegram), ephemeral messages (like Snapchat), NFT marketplace for profile pictures, and integrated QP cryptocurrency wallet.

Users can chat completely anonymously OR sign up with email for persistent accounts - no phone number required. All messages automatically disappear after 3 days whether you log in or not, ensuring true privacy.

The application is built as a full-stack TypeScript application using React + Express.js, PostgreSQL via Neon, WebSocket real-time communication, and includes a public marketing website showcasing our privacy-first approach.

## Recent Updates (November 7, 2025)

### NEW: Stories Feature (Like Telegram, But Better!)
- **24-Hour Stories**: Post text or image stories that disappear after 24 hours
- **Free Tier**: 3 stories per day for free users (vs Telegram's 1 day)
- **VIP Tier**: Unlimited stories for VIP users (5+ stories)
- **Circular Avatars**: Instagram/Telegram-style story rings at top of chat list
- **Gradient Indicators**: Unviewed stories show colorful gradient ring
- **View Counts**: See how many people viewed your story
- **Auto-progression**: Stories auto-advance every 5 seconds
- **Progress Bars**: Visual indicators showing story timeline
- **Swipe Navigation**: Navigate between stories with left/right buttons

### NEW: Public Marketing Website
- **Hero Section**: Compelling value proposition highlighting quantum encryption
- **Features Showcase**: Cards for E2EE, anonymity, payments, Stories
- **How It Works**: Step-by-step guide for new users
- **Conversion-Focused**: Clear CTAs driving users to sign up
- **Dark Theme**: Matches Discord/Telegram aesthetic
- **Route**: `/landing` for marketing, `/` for app

### EXISTING: Auto-Delete Messages (3 Days)
- All messages automatically disappear after 3 days
- Server-side cleanup job runs every 5 minutes
- Happens whether you log in or not - guaranteed privacy
- Can't be disabled - privacy by default

### Fixed Critical Video Calling Bug (October 28, 2025)
- **Issue**: Remote video wasn't displaying on most devices due to React lifecycle bug
- **Root Cause**: useEffect cleanup running prematurely when props changed, stopping tracks immediately after connection
- **Solution**: Added `hasInitializedRef` flag to prevent re-initialization during active calls
- **Result**: Both local and remote video now display correctly on all devices
- **Note**: Browser caching can prevent fixes from deploying - requires hard refresh (Ctrl+Shift+R)

## ⚠️ CRITICAL - DO NOT MODIFY

**The following features are production-stable and must NOT be changed without explicit user request:**

### 1. Quantum-Resistant Encryption (ML-KEM-768)
- **Location**: `client/src/lib/encryption.ts`
- **Package**: `@noble/post-quantum` (pure JavaScript, no WebAssembly)
- **DO NOT**: Replace with SHA256, crypto-js only, or any non-quantum-resistant solution
- **DO NOT**: Modify the encryption algorithm or key exchange mechanism
- **Current Status**: ✅ Working - tested and verified October 28, 2025
- **Why**: User explicitly required quantum-proof encryption as core requirement
- **If broken**: Messages will not decrypt, security compromised

### 2. Video/Voice Calling (WebRTC)
- **Location**: `client/src/components/CallModal.tsx`
- **Critical Pattern**: Uses refs for `sendWebSocketMessage`, `currentUser`, `otherUser` callbacks
- **DO NOT**: Modify the useEffect dependencies or ref pattern
- **DO NOT**: Change how peer connections are initialized
- **Current Status**: ✅ Working - stable as of October 28, 2025
- **Why**: Prevents peer connection re-initialization bugs
- **If broken**: Video calls will fail to connect or disconnect randomly
- **Latest Fix**: hasInitializedRef prevents re-initialization during active calls

**Before modifying either feature, ALWAYS ask the user first.**

## User Preferences

Preferred communication style: Simple, everyday language.

## System Architecture

### Frontend Architecture

**Framework & Build System**
- React 18 with TypeScript for type-safe component development
- Vite as the build tool and development server for fast HMR (Hot Module Replacement)
- Wouter for lightweight client-side routing (alternative to React Router)
- React Query (TanStack Query) for server state management, caching, and data synchronization

**UI Component System**
- shadcn/ui component library built on Radix UI primitives
- Tailwind CSS for utility-first styling with custom design tokens
- Design system follows "New York" style variant with customized color palette
- Supports both dark mode (primary) and light mode themes
- Design philosophy inspired by Discord, Telegram, and Slack for clean messaging UX

**State Management Strategy**
- Server state: Managed by React Query with automatic caching and invalidation
- Local state: React hooks (useState, useEffect) for component-level state
- Anonymous user identity: Stored in localStorage with client-side generation
- No global state management library (Redux/Zustand) - relying on React Query and context

**Authentication Approach**
- Dual authentication system supporting both anonymous and email-based accounts
- Anonymous mode: Client-side identity generation with unique `user_<uuid>` naming pattern
  - Anonymous users get names like `user_a3f2b1c5` to prevent collisions
  - Automatically deleted on logout
  - Server cleanup job runs hourly to remove anonymous users inactive for 24+ hours
- Authenticated mode: Email/password signup and login with bcrypt password hashing
- Users can switch between anonymous and authenticated modes seamlessly
- Custom `x-user-id` header attached to all API requests for user identification
- **CRITICAL**: `getCurrentUserId()` checks authenticated user first (from localStorage 'authUser'), then falls back to anonymous ID
- **Server-side**: `resolveUserId()` helper accepts both local IDs (anonymous) and database IDs (authenticated)
- In-memory mapping on server between local user IDs and database user IDs (for anonymous users)
- Login/validate endpoints restore user to in-memory maps on server restart
- Friend request system for connecting with other users

### Backend Architecture

**Server Framework**
- Express.js for REST API endpoints
- WebSocket Server (ws library) for real-time bidirectional communication
- TypeScript for type safety across the entire backend

**API Design Pattern**
- RESTful endpoints for CRUD operations (users, conversations, messages, payments)
- WebSocket events for real-time features (typing indicators, online status, new messages)
- All routes mounted under `/api` prefix
- Custom middleware for request logging and user identification

**Database Layer**
- Drizzle ORM for type-safe database interactions
- Repository pattern through `IStorage` interface with `DatabaseStorage` implementation
- Schema-first approach with Drizzle migrations
- Database operations abstracted behind storage interface for potential future swapping

**Real-time Communication**
- WebSocket connections authenticated via initial "auth" message with userId
- Client-to-server events: typing, stop_typing, auth
- Server-to-client events: user_online, user_offline, user_typing, user_stop_typing, new_message
- Connection state managed in-memory with Map of userId to WebSocket connections
- Broadcasting mechanism for sending events to specific users or all connected clients

**File Upload Strategy**
- Uppy library on frontend for file selection and upload UI
- Direct client-to-storage upload pattern (PUT to pre-signed URL)
- Google Cloud Storage via Replit Object Storage sidecar service
- Server generates upload URLs, client performs upload, server receives final path

### Data Model

**Core Entities**
- **Users**: Tracks display name, email (optional for anonymous), password hash (for authenticated users), avatar color, online status, isAnonymous flag, isVip flag, last seen timestamp, equipped NFT ID for profile picture
- **Conversations**: Many-to-many relationship between two users (user1Id, user2Id) or group chats
- **Messages**: Belongs to conversation, contains senderId, content (text), optional imageUrl, read status, isEphemeral flag, timerSeconds, expiresAt timestamp
- **Stories**: User-posted stories with mediaUrl or textContent, backgroundColor, viewCount, expiresAt (24 hours)
- **Story Views**: Tracks which users viewed which stories
- **Payments**: Tracks payment transactions between users with QP (Quantum Points) transfers
- **Friend Requests**: Tracks friend connections between users with status (pending, accepted, declined)
- **NFT Profile Pictures**: One-of-a-kind profile pictures with rarity levels (common, rare, epic, legendary), pricing, and supply tracking
- **User NFT Ownership**: Tracks which NFTs users own and when they purchased them
- **QP Withdrawals**: Withdrawal requests for Quantum Points with blockchain hash verification

**Key Relationships**
- One conversation per unique user pair (no duplicate conversations)
- Messages reference both conversation and sender
- Payments reference both sender (fromUserId) and recipient (toUserId)

**Schema Validation**
- Zod schemas generated from Drizzle tables using `drizzle-zod`
- Runtime validation on API endpoints using insertSchema variants
- TypeScript types exported from schema for type safety across frontend and backend

### External Dependencies

**Database**
- **Neon Serverless PostgreSQL**: Primary database (requires `DATABASE_URL` environment variable)
- Connection pooling via `@neondatabase/serverless` with WebSocket support
- Drizzle ORM for migrations and query building

**Object Storage**
- **Google Cloud Storage**: Image storage via Replit Object Storage sidecar
- Service account authentication through sidecar endpoint at `127.0.0.1:1106`
- Public object access with configurable search paths via `PUBLIC_OBJECT_SEARCH_PATHS` environment variable

**Payment Processing**
- **Stripe**: Payment intent creation and processing
- Client-side: `@stripe/stripe-js` and `@stripe/react-stripe-js` for checkout UI
- Server-side: Stripe SDK for payment intent management (not fully implemented in provided code)

**WebSocket Communication**
- **ws library**: Native WebSocket implementation for Node.js
- Custom protocol for event types and message structure
- No external WebSocket framework (Socket.io not used)

**Quantum-Resistant Encryption** (October 28, 2025)
- **@noble/post-quantum**: Pure JavaScript implementation of NIST-standardized post-quantum cryptography
- **ML-KEM-768** (FIPS 203): Key encapsulation mechanism for secure key exchange - quantum-resistant replacement for classical ECDH
- **Algorithm**: CRYSTALS-Kyber finalized standard with 256-bit quantum security
- **Key Features**:
  - Pure JavaScript (no WebAssembly required) - works in all browsers without vite.config.ts modifications
  - End-to-end encrypted messages for one-on-one chats
  - Each message encrypted with unique shared secret derived from ML-KEM encapsulation
  - Public keys stored in database (text field, ~1184 bytes for ML-KEM-768)
  - Private keys stored in browser localStorage
  - Encrypted message format: `"ciphertext:encrypted"` where ciphertext is base64-encoded KEM ciphertext
  - AES-256 symmetric encryption for message content using KEM-derived shared secret
  - Group chats currently unencrypted (future enhancement)
- **Performance**: ~3,000+ ops/sec for key encapsulation/decapsulation on modern hardware
- **Security**: Resistant to attacks by both classical and quantum computers per NIST FIPS 203 standard
- **Migration Note**: Old messages encrypted with previous SHA256-based system are undecryptable - users need to regenerate keys

**Development Tools**
- **Replit-specific plugins**: Runtime error overlay, cartographer (code mapping), dev banner
- **TypeScript**: Strict mode enabled with path aliases for clean imports
- **ESBuild**: Production server bundling with ESM output format