# Aurora Motion System (`AURORA_MOTION.md`)

Centralized motion tokens and primitives live in `client/src/lib/motion.ts` and `client/src/components/aurora/MotionPrimitives.tsx`.

## 1. Timing & Spring Tokens

| Token | Value | Usage |
| --- | --- | --- |
| `MOTION_DURATIONS.fast` | `0.14s` | Hover/magnetic settles, exit fades |
| `MOTION_DURATIONS.normal` | `0.22s` | Staggered list items, drawers |
| `MOTION_DURATIONS.slow` | `0.36s` | Clip-path reveals |
| `MOTION_DURATIONS.hero` | `0.48s` | Hero blur-to-focus entrance |
| `MOTION_EASINGS.aurora` | `[0.22, 1, 0.36, 1]` | Primary deceleration curve |
| `MOTION_SPRINGS.snappy` | `stiffness: 420, damping: 32` | Modals & segmented pills |
| `MOTION_SPRINGS.sidebar` | `stiffness: 350, damping: 30` | Sidebar width & slide-over drawers |

## 2. Effect Inventory & Cost

| Effect | Where Used | Cost / GPU Impact | Reduced-Motion & FOCUS Fallback |
| --- | --- | --- | --- |
| CSS Route Reveal (`.route-enter`) | `AppShell` `<Outlet />` | Low (CSS-only `180ms` opacity `0.01 -> 1` + `6px` rise, `animation-fill-mode: backwards`, no leftover `transform`) | Disabled under `prefers-reduced-motion` and `data-reduce-effects="true"` |
| `HeroFocusEntrance` | `LandingPage` hero | Low (`opacity`, `filter: blur(6px -> 0)`, `y` over `480ms`) | Renders static `<div>` immediately |
| `MagneticButton` | `LandingPage` primary CTA | Low (2D transform only on `pointer: fine`) | Disabled on touch, reduced motion, and FOCUS routes |
| `CountUpNumber` | Overview / score metrics | Low (`requestAnimationFrame` 420ms ease-out) | Renders final number immediately |
| `ParticleSeal` | `StudentResultPage` (`CLEAN` seal only) | Low (6 CSS-transformed dots, 900ms one-shot) | Omitted when reduced motion is active |
| `clipRevealVariants` / `staggerListVariants` | Styleguide & list reveals | Low (`clipPath` / `y` + `opacity`) | Static instant render under `AuroraMotionGate` |

## 3. Global Suppression Rules

1. **OS Reduced Motion**: Respects `prefers-reduced-motion: reduce`.
2. **Global "Reduce Effects" Setting**: Persisted in `localStorage` (`proctoriq-reduce-effects`) and toggleable from the User Profile Menu (`AppShell.tsx`). Sets `data-reduce-effects="true"` on `<html>` and switches `MotionConfig` to `reducedMotion="always"`.
3. **FOCUS / GPU-Quiet Routes**: Active exam (`/student/session/*`), Live Monitor (`/proctor`), and Recording Playback (`/recordings/*`) automatically enforce `reducedMotion="always"` via `AuroraMotionGate` and static CSS backgrounds via `AuroraBackground`.
4. **Navigation Safety**: No `AnimatePresence mode="wait"` on route trees, zero artificial navigation delays, and no persistent `transform` left on page containers.
