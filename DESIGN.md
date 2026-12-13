# SnapClass Design System (`DESIGN.md`)

SnapClass is a real-time classroom quiz platform built around **high-legibility editorial clarity**, **zero visual clutter**, and **projector-grade contrast**. The visual language is derived directly from `/logo.png` (SnapClass blue-to-cyan graduation cap & viewfinder icon with an amber confirmation mark).

---

## 1. Design Principles (Impeccable Engineering)

- **Clarity Over Decoration:** Every pixel serves either comprehension (reading a question from row 15 of a lecture hall) or fast interaction (tapping an answer card on a phone screen).
- **Light-First High Contrast:** Crisp `#F8FAFC` paper-slate canvas, pure `#FFFFFF` elevated cards, and `#E2E8F0` `1px` structural hairlines.
- **Strictly Prohibited:** Purple/indigo gradients, neon glows, 3D glassmorphism, floating decorative blobs, generic AI sparkle/robot icons, or synthetic marketing fluff.
- **Responsive Dual Modes:**
  - **Student Mobile Mode (`/`, `/play/[roomCode]`):** Single-column layout, minimum `48px` tap targets, large tactile option tiles, zero horizontal overflow, instant pressed/locked feedback.
  - **Projector Widescreen Mode (`/host/[roomCode]`):** High-contrast typography sized for distance legibility, oversized `6`-character room code in monospace, prominent QR code frame, and calm, structured Top 5 leaderboard.

---

## 2. Color Tokens

| Token | Hex | Usage |
| :--- | :--- | :--- |
| `--bg-canvas` | `#F8FAFC` | Primary page background |
| `--bg-surface` | `#FFFFFF` | Cards, panels, inputs, answer tiles |
| `--bg-subtle` | `#F1F5F9` | Table headers, secondary badges, neutral pills |
| `--border-hairline` | `#E2E8F0` | `1px` structural borders & dividers |
| `--border-strong` | `#CBD5E1` | Hover borders & input outlines |
| `--text-primary` | `#0F172A` | Primary headings, question text, student names |
| `--text-secondary` | `#475569` | Labels, metadata, roll numbers, captions |
| `--text-muted` | `#64748B` | Helper text, empty-state copy |
| `--brand-primary` | `#1D63ED` | Primary buttons, active focus rings, progress bars |
| `--brand-primary-hover` | `#1652C7` | Primary button hover state |
| `--brand-primary-tint` | `#EFF6FF` | Selected option fill, active tab surface |
| `--brand-accent` | `#0EA5E9` | Secondary highlights, live connection dot, timer accent |
| `--highlight-amber` | `#F59E0B` | Correct/rank highlight amber, #1 rank badge, streak/star accent |
| `--highlight-amber-tint` | `#FFFBEB` | Top rank row tint / amber banner surface |
| `--status-correct` | `#059669` | Confirmed correct answer state |
| `--status-correct-tint` | `#ECFDF5` | Correct feedback surface |
| `--status-wrong` | `#DC2626` | Incorrect answer / destructive action |
| `--status-wrong-tint` | `#FEF2F2` | Incorrect feedback / error alert surface |

---

## 3. Typography

- **Display & UI Sans:** `Plus Jakarta Sans` (weights `500`, `600`, `700`, `800`) — crisp geometric proportions with open apertures for quick reading on mobile and projectors.
- **Monospace:** `JetBrains Mono` (weights `500`, `700`) — strictly applied to `6`-character room codes, countdown timers, roll numbers, and numerical score columns (`font-variant-numeric: tabular-nums`).

### Type Scale
- **Projector Room Code:** `3rem`–`4.5rem` (`48px`–`72px`), `800` weight, `0.14em` tracking, monospace.
- **Projector Question:** `1.75rem`–`2.25rem` (`28px`–`36px`), `700` weight, `1.25` line-height.
- **Page Heading (`h1`):** `1.75rem`–`2rem` (`28px`–`32px`), `700` weight, `-0.02em` tracking.
- **Card Heading (`h2`):** `1.125rem`–`1.25rem` (`18px`–`20px`), `600` weight.
- **Body / Question Copy:** `1rem` (`16px`), `400`/`500` weight, `1.5` line-height.
- **Caption / Meta:** `0.8125rem` (`13px`), `500` weight.

---

## 4. Shape, Elevation & Motion

- **Card Radius:** `12px` (`rounded-xl`)
- **Control / Input / Button Radius:** `8px` (`rounded-lg`)
- **Badge / Chip Radius:** `6px` or `9999px` (pill for live status indicators)
- **Elevation:** `1px solid #E2E8F0` hairline border + subtle `0 1px 2px rgba(15, 23, 42, 0.04)` shadow. Elevated modals/drawers use `0 12px 32px -8px rgba(15, 23, 42, 0.12)`.
- **Answer Option Identification:** Distinct letter badges (`A`, `B`, `C`, `D`) in neutral hairline squares that transition cleanly to `#1D63ED` when selected, `#059669` when correct, and `#DC2626` when wrong.
- **Motion:** Crisp `150ms` transitions for hover/selection states; smooth GPU-composited width/scale transitions for countdown progress bars. No floating idle animations.
