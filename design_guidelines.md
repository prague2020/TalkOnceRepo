# Design Guidelines: Anonymous Messaging & Payment Platform

## Design Approach
**Reference-Based Approach** drawing from modern messaging applications:
- **Primary References**: Discord (community feel), Telegram (clean messaging), Slack (productivity focus)
- **Key Principle**: Prioritize communication clarity and interaction speed over visual decoration
- **Philosophy**: Every pixel serves the conversation - no distracting elements

## Core Design Elements

### A. Color Palette

**Dark Mode (Primary)**
- Background Primary: 222 13% 9% (deep slate, main canvas)
- Background Secondary: 222 13% 11% (sidebar, raised surfaces)
- Background Tertiary: 222 13% 14% (message bubbles - received)
- Accent Primary: 220 90% 56% (brand blue for CTAs, links, sent messages)
- Accent Secondary: 168 76% 42% (teal for online status, success states)
- Text Primary: 210 40% 98% (main text)
- Text Secondary: 215 20% 65% (timestamps, metadata)
- Border Subtle: 217 19% 20% (dividers, message separators)

**Light Mode (Secondary)**
- Background Primary: 0 0% 100%
- Background Secondary: 220 14% 96%
- Background Tertiary: 220 13% 91%
- Accent Primary: 220 90% 56% (consistent across modes)
- Text Primary: 222 47% 11%
- Text Secondary: 215 16% 47%

### B. Typography
**Font Stack**: 'Inter', -apple-system, BlinkMacSystemFont, 'Segoe UI', system-ui, sans-serif
- **Display (User Names)**: 16px, font-semibold (600)
- **Body (Messages)**: 15px, font-normal (400), line-height-relaxed
- **Metadata (Timestamps)**: 12px, font-medium (500)
- **Input Text**: 15px, font-normal (400)
- **Button Text**: 14px, font-semibold (600)

### C. Layout System
**Spacing Primitives**: Use tailwind units of **2, 3, 4, 6, 8** exclusively
- Component padding: p-4
- Section spacing: gap-6, space-y-6
- Tight groupings: gap-2, gap-3
- Large separations: gap-8, py-8

**Layout Structure**:
- Sidebar: Fixed 280px width (w-70), collapsible on mobile
- Main chat area: flex-1 with max-w-4xl constraint
- Right panel (profiles/settings): 320px when active
- Message bubbles: max-w-lg for readability

### D. Component Library

**Navigation Sidebar**
- Background: bg-secondary with subtle border-r
- Contact list items: Hover state with bg-tertiary transition
- Active conversation: bg-accent/10 with left border indicator (border-l-4)
- Avatar thumbnails: 40px circle with online status dot (8px, absolute positioned)
- Unread badge: Small pill (h-5, px-2) with count, positioned absolute top-right

**Chat Interface**
- Message bubbles (sent): bg-accent-primary, text-white, rounded-2xl rounded-br-md, p-3, ml-auto
- Message bubbles (received): bg-tertiary, text-primary, rounded-2xl rounded-bl-md, p-3, mr-auto
- Timestamp: text-xs, text-secondary, mt-1, positioned below bubble
- Typing indicator: Three animated dots (w-2 h-2), gap-1, subtle bounce animation
- Message input: Fixed bottom bar (h-16), bg-secondary, border-t, with attachment and send buttons

**User Profiles (Right Panel)**
- Profile header: Large avatar (96px), name, online status, last seen
- Action buttons section: Grid of 2 columns, gap-3
  - Send Message: Primary button, full visual weight
  - Send Money: Accent button (teal), icon + text
  - Share Image: Outline button with icon
- Profile info cards: Subtle bg-tertiary, rounded-lg, p-4, space-y-3

**Image Sharing**
- Thumbnail grid: 2-3 columns, gap-2, aspect-square, rounded-lg
- Full view modal: Centered overlay, dark backdrop (bg-black/90), max-h-screen
- Upload button: Dashed border, hover state with bg-tertiary/50

**Payment Modal**
- Clean centered modal (max-w-md), bg-secondary, rounded-xl, p-6
- Amount input: Large text (text-3xl), centered, border-b focus state
- Currency toggle: Segmented control (Crypto/Fiat)
- Confirm button: Full-width, bg-accent, prominent shadow

**Status Indicators**
- Online: 8px circle, bg-green-500, ring-2 ring-background
- Away: bg-yellow-500
- Offline: bg-gray-500
- Typing: Animated ellipsis, text-secondary

**Form Inputs**
- Background: bg-tertiary (darker in dark mode)
- Border: 1px, border-subtle, focus:border-accent transition
- Padding: px-4 py-3
- Rounded: rounded-lg consistently
- Placeholder: text-secondary

### E. Interaction Patterns

**Message Sending**
- Enter to send (no animation needed - instant)
- Shift+Enter for new line
- Sent messages appear immediately (optimistic UI)

**Real-time Updates**
- New message: Subtle slide-in from bottom (150ms ease-out)
- Typing indicator: Fade in/out (200ms)
- Online status changes: Color transition (300ms)

**Image Upload**
- Click to upload or drag-drop zone
- Thumbnail preview before send
- Progress indicator (linear, accent color)

**Hover States** (Desktop only)
- Message options (delete, react): Fade in on message hover
- Contact items: Subtle bg shift (100ms)
- Buttons: Standard scale-[0.98] on active

## Special Considerations

**Anonymous User Identity**
- Auto-generated avatar: Colored circles with initials or abstract patterns
- Display name: "User_[random4digits]" editable on first interaction
- Persistent ID: Stored in localStorage, seamless across sessions

**Mobile Responsiveness**
- Sidebar becomes full-screen overlay with slide-in animation
- Message input remains fixed at bottom (safe-area-inset-bottom)
- Profile panel slides up from bottom as sheet
- Touch-optimized tap targets (min 44px height)

**Accessibility**
- Maintain WCAG AAA contrast ratios for all text
- Focus indicators on all interactive elements (ring-2 ring-accent)
- Screen reader announcements for new messages
- Keyboard navigation for all features (Tab, Arrow keys for message history)

**No Distracting Animations**
- Avoid: Message send animations, elaborate transitions, particle effects
- Use: Functional animations only (loading states, status changes)
- Duration: Keep all transitions under 300ms

This design creates a professional, Discord-like messaging experience optimized for anonymous real-time communication with integrated payment features. The interface prioritizes conversation clarity while maintaining modern visual appeal through thoughtful use of color, spacing, and typography.