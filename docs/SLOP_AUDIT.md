# ProctorIQ UI Anti-Slop Audit Report

Audit of `client/src/` on branch `design/anti-slop` against the Anti-Slop Rules.

---

## 1. Hardcoded or Fake Statistics

| File | Line(s) | Hardcoded / Fake Value | Real Data? |
| --- | --- | --- | --- |
| `client/src/pages/LandingPage.tsx` | 51–56 | `99.98% Integrity Enforced`, `< 20ms Telemetry Latency`, `100% ACID Guarantees`, `0 Setup Calibration` | No (invented marketing numbers) |
| `client/src/pages/LandingPage.tsx` | 38, 135 | `sub-20ms WebSocket telemetry`, `<20ms Real-time Telemetry` | No (invented latency) |
| `client/src/components/landing/FeatureBento.tsx` | 20 | `Sub-20ms WebSocket telemetry` | No (invented latency) |
| `client/src/components/layout/AuthLayout.tsx` | 98, 117–118 | `Sub-20ms WebSocket Telemetry Stream`, `99.98% VERIFIED INTEGRITY`, `50,000+ SESSIONS` | No (invented stats) |
| `client/src/components/landing/MockDashboardCard.tsx` | 56, 65–68, 72–97 | `1436` Examinees, `98.6%` Avg Trust, `45` Deflected, `13ms ws` latency, `99.4%` confidence, random jitter timer | No (simulated / not labeled "Sample data") |

---

## 2. Fake Testimonials, Customer Names, Logos, or Quotes

| File | Line(s) | Finding |
| --- | --- | --- |
| `client/src/components/layout/AuthLayout.tsx` | 114–129 | Fake testimonial card quoting `"ProctorIQ transformed high-stakes remote evaluations..."` attributed to `"Dr. Elena Vance — Chief Academic Officer"` with `EV` avatar badge. |

---

## 3. Banned Words & Buzzwords

| File | Line(s) | Banned Word / Phrase |
| --- | --- | --- |
| `client/src/pages/LandingPage.tsx` | 84 | `Zero-Trust` (`DBMS-Enforced Zero-Trust Exam Core`) |
| `client/src/pages/LandingPage.tsx` | 90 | `Mission Control` (`Mission Control for ProctorIQ`) |
| `client/src/pages/LandingPage.tsx` | 96 | `orchestration` (`Authoritative anti-cheating orchestration...`) |
| `client/src/pages/LandingPage.tsx` | 330 | `Zero-Trust` (`Zero-Trust Assessment Systems`) |
| `client/src/components/layout/AuthLayout.tsx` | 50, 70, 72, 77, 150 | `ZERO-TRUST`, `Mission Control`, `Zero-Trust`, `orchestration`, `Zero-Trust` |
| `client/src/components/landing/FeatureBento.tsx` | 67 | `Zero-Trust` (`Zero-Trust Architectural Foundation`) |
| `client/src/pages/LoginPage.tsx` | 360 | `ZERO-TRUST` |
| `client/src/pages/NotFoundPage.tsx` | 38 | `Return to Mission Control` |
| `client/src/pages/ProctorDashboardPage.tsx` | 538 | `Proctor Mission Control` |
| `client/src/pages/StudentProfilePage.tsx` | 160 | `Zero-trust baseline` |
| `client/src/components/ui/Navbar.tsx` | 27 | `Mission Control` |
| `client/src/pages/styleguide/sections/LoadingEmptySection.tsx` | 602 | `Zero-Trust Telemetry Engine` |

---

## 4. Decorative Gradients, Glows/Neon Shadows, Glassmorphism, and Blurred Blobs

| Pattern | Files Affected |
| --- | --- |
| **Decorative brand gradients** (`bg-gradient-to-*` on buttons, headings, top bars, avatars) | `LandingPage.tsx` (L91, L105, L156, L281, L282, L299), `AuthLayout.tsx` (L42, L71, L124), `MockDashboardCard.tsx` (L105), `NeonButton.tsx` (L37), `LoginPage.tsx` (L514), `StudentExamPage.tsx` (L1175–1176), `StudentResultPage.tsx` (L168–171) |
| **Blurred decorative blobs & ambient glows** (`blur-2xl`, `blur-3xl`, `aurora-backdrop`) | `AuthLayout.tsx` (L21–26), `FeatureBento.tsx` (L84), `NotFoundPage.tsx` (L10) |
| **Glassmorphism** (`backdrop-blur-*`) | `AuthLayout.tsx` (L115), `GlassCard.tsx`, `Modal.tsx`, `Drawer.tsx`, `Navbar.tsx`, `AppShell.tsx`, `ViolationWarningOverlay.tsx` |
| **Neon / inset glows** (`shadow-accent/*`, `shadow-[inset_...]`, `--accent-glow`) | `LandingPage.tsx` (L105, L299), `AuthLayout.tsx` (L42), `StudentExamPage.tsx` (L670, L672), `accents.css` |

---

## 5. Repeated Identical Card Patterns & Uniform Screen Layouts

- `client/src/pages/LandingPage.tsx`:
  - `STEPS` (L189–227): 3 identical rounded cards with step number, badge, icon-in-square, title, description, and `"Automated Protocol ->"`.
  - `VIOLATION_MATRIX` (L249–275): 6 identical cards instead of a compact penalty table.
- `client/src/components/landing/FeatureBento.tsx` (L75–112): 4 identical 2x2 cards with icon-in-square, badge, title, description, and footer link.

---

## 6. ALL-CAPS Monospace Labels (`uppercase` + `font-mono`)

Found across 9 page files (25 occurrences) plus components:
- `AdminDashboardPage.tsx` (2), `LandingPage.tsx` (2), `LoginPage.tsx` (1), `NotFoundPage.tsx` (1), `ProctorDashboardPage.tsx` (1), `SimulatorPage.tsx` (6), `StudentDashboardPage.tsx` (2), `StudentExamPage.tsx` (3), `StudentResultPage.tsx` (7), `MockDashboardCard.tsx` (`Examinees`, `Avg Trust`, `Deflected`), `AuthLayout.tsx` (`DBMS-ENFORCED ACADEMIC INTEGRITY ENGINE`, `NODE ONLINE • MYSQL 8.0 ACID`).

---

## 7. Decorative Icons in Colored Squares & Emoji in UI

- **Icons in colored squares above headings/cards**: `LandingPage.tsx` (L207, L283), `FeatureBento.tsx` (L88), `AuthLayout.tsx` (L42, L84, L94, L104), `NotFoundPage.tsx` (L14).
- **Emoji / symbols in product UI**:
  - `client/src/components/admin/ViolationRulesManager.tsx:422` (`💡`)
  - `client/src/pages/SimulatorPage.tsx:708` (`🔥`)
  - `client/src/components/layout/CommandPalette.tsx:211,219,227,244` (`✓` — replace with Lucide `Check` icon)
  - `client/src/components/student/PreExamChecklistModal.tsx:384` (`✓` — replace with Lucide `Check` icon)
  - `client/src/pages/auth/ResetPasswordPage.tsx:336` (`✓` — replace with Lucide `Check` icon)

---

## 8. Looping Decorative Animations

- `LandingPage.tsx:81` (`animate-ping` on status pill), `LandingPage.tsx:284` (`animate-pulse` on Terminal icon in CTA).
- `AuthLayout.tsx:60` (`animate-ping` on status pill).
- `MockDashboardCard.tsx:72–98` (`setInterval` continuously mutating fake numbers every 2.8s).
- `EmergencyBanner.tsx:53` (`repeat: Infinity` decorative loop if not strictly an active emergency state).
