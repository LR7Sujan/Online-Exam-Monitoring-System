# Auth Transition Motion Reference Specification

> [!NOTE]
> **Reference Video Status**: No reference video file (`.mp4`, `.webm`, `.mov`, `.mkv`, or `.gif`) was found in `/docs`, `/docs/reference`, `/assets`, or the project root. Therefore, no video frames could be extracted. This specification is authored directly from the project brief and awaits user approval before Phase 3.

---

## 1. Motion Overview

- **Direction (`Sign in` → `Create account`)**:
  - **Visual panel** (`Logo`, headline, `AuthVisual`, `SUPPORTING_POINTS`): slides **left → right** from the left `~55%` desktop column to the right `~55%` desktop column.
  - **Morphing curved boundary**: a transient `pointer-events-none` curved-edge sweep (`clip-path: ellipse(...)` + `opacity`) travels across the viewport during the transition, using `--accent-from` / `--accent-via` tokens (no white flash, no extra WebGL canvas).
  - **Sign-in form**: leaves immediately (no blocking exit overlap).
  - **Registration form (`Create account`)**: appears on the left `~45%` desktop column with a coordinated horizontal slide + opacity reveal, immediately focusable and usable without waiting for the animation to finish.
  - **Branding, heading, and illustration**: animate smoothly to their new column positions via GPU `transform` (`x`) and `opacity` without remounting `AuthVisual`.

- **Reversibility (`Create account` → `Sign in`)**:
  - Fully symmetric reversal: the visual panel slides **right → left** back to the left column, the curved boundary sweeps in the opposite direction, the registration form leaves, and the Sign-in form appears on the right.

---

## 2. Timing, Easing & Performance Rules

| Property | Specification |
|---|---|
| **Total duration** | **720 ms** (within `650–850 ms` budget) |
| **Easing** | `cubic-bezier(0.22, 1, 0.36, 1)` (`[0.22, 1, 0.36, 1]`) |
| **Animated CSS properties** | `transform`, `opacity`, `clip-path` **only** (zero layout-thrashing properties) |
| **Initial load** | Content visible by default (`initial={false}`), never gated on JS animation |
| **Rapid repeated switching** | Interruptible via `useAnimationControls().stop()` + timer cleanup; always settles on the latest selected mode |
| **Reduced motion (`prefers-reduced-motion: reduce`)** | Duration collapses to `0 ms`, `x: 0`, and curved-edge sweep is omitted |
| **WebGL canvas** | Single `AuroraShaderCanvas` instance mounted in `AuroraProvider`; never remounted or duplicated |
