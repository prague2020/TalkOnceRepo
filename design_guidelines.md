# Design Guidelines: TalkOnce Marketing Landing Page

## Design Approach
**Reference-Based Approach** drawing from modern tech product marketing:
- **Primary References**: Discord's landing page (bold typography, dark aesthetic), Telegram's security messaging (trust indicators), Linear (clean sections, subtle animations)
- **Key Principle**: Communicate security and trust through confident design without overwhelming visuals
- **Philosophy**: Professional minimalism with purposeful visual elements that reinforce quantum-resistant encryption messaging

## Core Design Elements

### A. Typography
**Font Stack**: 'Inter', -apple-system, BlinkMacSystemFont, 'Segoe UI', system-ui, sans-serif

- **Hero Headline**: 56px (text-5xl lg:text-6xl), font-bold (700), tracking-tight, line-height-none
- **Section Headlines**: 36px (text-4xl), font-bold (700), tracking-tight
- **Feature Titles**: 20px (text-xl), font-semibold (600)
- **Body Copy**: 16px (text-base), font-normal (400), line-height-relaxed (1.625)
- **Metadata/Labels**: 14px (text-sm), font-medium (500), tracking-wide, uppercase
- **CTA Buttons**: 16px (text-base), font-semibold (600)

### B. Color Palette (Dark Mode Primary)

**Backgrounds**
- Primary: `#0a0e1a` (deep navy, almost black)
- Secondary: `#111827` (slate for cards/sections)
- Tertiary: `#1e293b` (elevated surfaces)

**Accents & Brand**
- Primary (CTAs): `#3b82f6` (vibrant blue)
- Security Accent: `#8b5cf6` (purple for encryption badges)
- Success/Trust: `#14b8a6` (teal for verified indicators)
- Gradient Overlay: Linear from `#3b82f6` to `#8b5cf6` (45deg)

**Text**
- Primary: `#f8fafc` (near white, high contrast)
- Secondary: `#94a3b8` (muted slate for descriptions)
- Tertiary: `#64748b` (timestamps, fine print)

**Borders & Dividers**
- Subtle: `#1e293b` (barely visible separators)
- Accent: `#3b82f6` with 20% opacity for glows

### C. Layout System
**Spacing Primitives**: Tailwind units of **4, 6, 8, 12, 16, 20, 24**
- Section padding: `py-20 lg:py-32` (generous breathing room)
- Container max-width: `max-w-7xl` for most sections, `max-w-6xl` for text-heavy
- Grid gaps: `gap-8 lg:gap-12` for feature cards
- Card padding: `p-8`
- Element spacing: `space-y-6` for stacked content

**Responsive Breakpoints**
- Mobile: Base (single column)
- Tablet: `md:` (2 columns where appropriate)
- Desktop: `lg:` (3-4 columns for feature grids)

### D. Section Specifications

#### 1. Hero Section (Full Viewport Height)
**Layout**: Centered content with large hero image
- Container: `min-h-screen flex items-center justify-center relative`
- Content wrapper: `max-w-4xl text-center z-10`
- Headline + subheadline + CTA cluster vertically stacked with `space-y-8`
- Two CTAs side-by-side: Primary "Start Chatting" (bg-blue-500, blurred backdrop), Secondary "Sign In" (border, blurred backdrop)
- Button styling: `backdrop-blur-md bg-white/10 border border-white/20` for glass effect

**Image**: Full-screen background
- Dark gradient overlay (top to bottom: `from-black/60 via-black/40 to-black/70`)
- Suggested imagery: Abstract encryption visualization, network nodes, or quantum computing aesthetic
- Position: `absolute inset-0 z-0`
- Subtle parallax effect on scroll

#### 2. Security Features Section
**Layout**: 2x2 grid on desktop, single column mobile
- Section background: `bg-secondary` with top border glow (`border-t border-accent/20`)
- Feature cards: `bg-tertiary rounded-2xl p-8` with hover lift (`hover:translate-y-[-4px] transition-transform`)
- Each card: Icon (64px, accent gradient fill), Title, Description
- Icons: Use shield, lock, fingerprint, key symbols from Heroicons

#### 3. Key Features Grid
**Layout**: 3-column grid (6 total features)
- Cards: `bg-secondary/50 backdrop-blur rounded-xl p-6 border border-subtle`
- Icon + Title + Short description (2-3 lines)
- Consistent icon size: 48px, teal accent color
- Grid: `grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6`

#### 4. How It Works Section
**Layout**: Numbered steps in horizontal timeline
- 3-step process cards
- Large step numbers (96px, gradient text from blue to purple)
- Step cards: `bg-tertiary rounded-xl p-8` connected by dotted lines
- Desktop: Horizontal flow, Mobile: Vertical stack
- Each step: Number, Title, Description, Small supporting icon

#### 5. Trust Section
**Layout**: Split 50/50 (Image left, content right on desktop)
- Background: `bg-primary` (darker for contrast)
- Content column: Trust badges, security certifications, testimonial quote
- Badge grid: 2x2 or 3 across showing: "Quantum-Resistant", "End-to-End Encrypted", "Zero-Knowledge", "Open Source"
- Each badge: Small icon, label, minimal card style
- Image: Lock/security visualization or abstract encrypted data flow

#### 6. Footer
**Layout**: Multi-column footer with newsletter signup
- 4 columns on desktop: Logo/tagline, Product links, Company links, Social/Contact
- Newsletter row above columns: Full-width input + button combo
- Background: `bg-secondary border-t border-subtle`
- Social icons: Horizontal row, 24px each, subtle hover states
- Fine print at bottom: Privacy, Terms, Copyright centered

### E. Component Library

**CTA Buttons (on Images)**
- Primary: `bg-blue-500/80 backdrop-blur-lg border border-white/20 px-8 py-4 rounded-full`
- Secondary: `bg-white/10 backdrop-blur-lg border border-white/30 px-8 py-4 rounded-full`
- Text: White, semibold, 16px
- No custom hover states (inherit default)

**Feature Cards**
- Background: `bg-tertiary` or `bg-secondary/50`
- Border: 1px subtle or none
- Rounded: `rounded-xl` or `rounded-2xl`
- Padding: `p-6` to `p-8`
- Shadow on hover: `hover:shadow-xl hover:shadow-blue-500/10`

**Section Headers**
- Label above headline: Small, uppercase, tracking-wide, accent color
- Headline: Large, bold, centered or left-aligned
- Description: Text-secondary, max-w-2xl, centered below headline
- Spacing: `space-y-4`

**Trust Badges**
- Small cards: `bg-tertiary/50 border border-accent/20 rounded-lg px-4 py-3`
- Icon + Text inline
- Subtle glow effect: `shadow-lg shadow-purple-500/5`

### F. Images

**Hero Background**
- Type: Abstract tech visualization (quantum particles, encryption grid, neural network)
- Treatment: Dark overlay gradient, slight blur (1-2px)
- Dimensions: Full viewport, cover positioning
- Fallback: Deep gradient from `#0a0e1a` to `#1e1b4b`

**Trust Section Image**
- Type: Isometric security illustration or 3D lock visualization
- Style: Geometric, modern, matching purple/blue color scheme
- Placement: Left side on desktop, above content on mobile
- Dimensions: Square aspect ratio preferred

**Feature Section Icons**
- Source: Heroicons (shield-check, lock-closed, key, finger-print, globe-alt, bolt)
- Style: Outline variant, 48-64px
- Color: Gradient from blue to purple or solid teal

### G. Animations (Minimal, Purposeful)

**Scroll-triggered (Subtle)**
- Feature cards: Fade up on scroll into view (stagger by 100ms)
- Trust badges: Gentle scale-in
- Step numbers: Count-up animation on view

**Hover States**
- Cards: Translate Y -4px, shadow increase (200ms ease)
- CTA buttons: Standard scale [0.98] on press
- Links: Underline slide-in from left

**Background Effects**
- Hero: Subtle gradient shift on mouse move (very gentle)
- Section backgrounds: No animations

### H. Accessibility & Quality

- All text maintains WCAG AAA contrast on dark backgrounds
- Focus indicators: `ring-2 ring-blue-500 ring-offset-2 ring-offset-background`
- Skip to main content link
- Semantic HTML5 sections
- Alt text for all images describing security/encryption themes
- Reduced motion media query respects user preferences

## Mobile Considerations

- Hero text: Reduce to 40px (text-4xl), adjust spacing to py-12
- Feature grids: Stack to single column, maintain padding
- CTA buttons: Full-width on mobile below sm breakpoint
- Footer: Stack columns vertically with space-y-8
- Trust section: Image above content, both full-width

This creates a premium, security-focused landing page that balances modern aesthetics with professional trustworthiness, using the dark theme and tech-forward visual language to reinforce TalkOnce's quantum-resistant encryption positioning.