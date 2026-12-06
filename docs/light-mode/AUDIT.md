# Crystal Aurora Light Mode Refinement — Phase 1 Audit

- **Branch**: `design/light-mode-crystal` (created from committed `fix/logo-lightmode-admin-pages`, clean working tree)
- **Dark Baseline Screenshots**: `/docs/light-mode/baseline-dark` (32 PNGs: 16 routes × 1440px & 390px)
- **Light Baseline Screenshots**: `/docs/light-mode/baseline-light` (32 PNGs: 16 routes × 1440px & 390px)
- **Source Files Modified in Phase 1**: None (`0` code edits)

---

## 1. Theme System Architecture

- **Provider**: `ThemeProvider` in `client/src/context/ThemeContext.tsx`
  - Persists `theme` (`'light' | 'dark' | 'system'`) in `localStorage` (`proctoriq-theme`, default `'dark'`).
  - Applies `.dark` or `.light` class + `style.colorScheme` on `document.documentElement` (`<html>`), with a `250ms` `.theme-transition` helper class.
- **Accent System**: `AccentProvider` in `client/src/context/AccentContext.tsx` + `client/src/styles/accents.css`
  - Persists `accent` (`'indigo' | 'cyan' | 'emerald' | 'amber' | 'rose'`) in `localStorage` (`proctoriq-accent`).
  - Sets `data-accent="<name>"` on `<html>`, scoped to `html:not(.dark)[data-accent="..."]` for light mode and `.dark[data-accent="..."]` for dark mode.
- **CSS Variable Files**:
  - `client/src/index.css` (`:root` for light Crystal Aurora, `.dark` for Midnight Aurora)
  - `client/src/styles/accents.css` (`--accent`, `--accent-from`, `--accent-via`, `--accent-to`, `--accent-soft`, `--accent-border`, `--ring`, `--accent-glow`, `--brand*`)
- **Tailwind Theme Config**: `client/tailwind.config.js`
  - `darkMode: 'class'`
  - Maps `background`, `foreground`, `primary`, `surface`, `surface-elevated`, `surface-2`, `border`, `border-strong`, `muted`, `muted-foreground`, `ring`, `accent.*`, `brand.*`, and semantic text colors (`safe`, `caution`, `danger`, `info`) via CSS variables and `withColorMix(...)`.

---

## 2. Token Map (Current `:root` vs Target Crystal Aurora Palette)

| Role | Current `:root` (`index.css`) | Target Crystal Aurora Palette |
|---|---|---|
| App background | `#F5F7FA` (`--background`) | `#F5F7FB` |
| Elevated surface | `#FFFFFF` (`--surface`, `--surface-elevated`) | `#FFFFFF` |
| Secondary surface | `#EDF2F7` (`--surface-2`, `--muted`) | `#EEF3F8` |
| Tinted panel | *(missing)* | `rgba(79, 70, 229, 0.04)` |
| Border | `#DCE3EB` (`--border`) | `#D9E2EC` |
| Strong border | `#CBD5E1` (`--border-strong`) | `#C7D4E5` |
| Primary text | `#0F172A` (`--foreground`) | `#0F172A` |
| Secondary text | `#475569` (`--muted-foreground`) | `#5B6B82` |
| Muted text | *(shares `--muted-foreground`)* | `#7A889D` |
| Primary blue / Indigo / Cyan | `--primary: #4F46E5`, `--accent: #1D4ED8` | Primary `#2563EB`, Indigo `#4F46E5`, Cyan `#06B6D4` |
| Semantic (Success / Warning / Critical) | `#047857` / `#B45309` / `#BE123C` | `#16A34A` / `#D97706` / `#DC2626` |

---

## 3. Existing Light-Mode Work to Reuse (Do Not Duplicate)

Added in the prior auth-lightmode phase and already present in `index.css`, `AuroraBackground.tsx`, `AuthVisual.tsx`, `AuthLayout.tsx`:
- `--auth-aurora-sky`, `--auth-aurora-periwinkle`, `--auth-aurora-lavender`, `--auth-aurora-ray`
- `--auth-card-bg`, `--auth-card-border`, `--auth-card-shadow`
- `--auth-glass-pill-bg`, `--auth-glass-pill-border`
- `@keyframes crystalAuroraDrift` and `SCRIM_OPACITY.cinematic.light` (`0.26`) in `AuroraBackground.tsx`

---

## 4. Component & Chart Inventory

- **Layouts & Navigation**: `layout/AppShell.tsx` (sidebar, topbar, breadcrumbs, connection pill), `layout/AuthLayout.tsx`, `layout/CommandPalette.tsx`, `layout/PageHeader.tsx`, `layout/SidebarStatusCard.tsx`, `ui/Navbar.tsx`
- **Cards, Surfaces & Primitives**: `ui/StatCard.tsx`, `ui/GlassCard.tsx`, `ui/GlassPrimitives.tsx`, `ui/BentoGrid.tsx`, `ui/EmptyState.tsx`, `ui/Skeleton.tsx`, `landing/FeatureBento.tsx`, `landing/MockDashboardCard.tsx`
- **Tables & Lists**: `ui/AnimatedTable.tsx`, `admin/ExamAttemptsCard.tsx`, `admin/ResultsAndExportTable.tsx`, `admin/UsersManagerTable.tsx`, `admin/ViolationRulesManager.tsx`, `proctor/ReviewQueueTable.tsx`
- **Forms, Inputs & Controls**: `ui/FloatingInput.tsx`, `ui/NeonButton.tsx`, `ui/Tabs.tsx`, `ui/ToggleSwitch.tsx`, `ui/AccentPicker.tsx`, `ui/ThemeToggle.tsx`, `auth/RoleSegmentedControl.tsx`
- **Modals, Drawers, Popovers & Notifications**: `ui/Modal.tsx`, `ui/Drawer.tsx`, `ui/OverlayPanel.tsx`, `notifications/NotificationPanel.tsx`, `notifications/StudentMessages.tsx`, `admin/ExamWizardModal.tsx`, `admin/ExamLifecycleModals.tsx`, `proctor/StudentDetailDrawer.tsx`, `proctor/TimeExtensionRequestsDrawer.tsx`, `student/PreExamChecklistModal.tsx`, `student/TimeExtensionModal.tsx`, `student/ViolationWarningOverlay.tsx`, `student/FullscreenExitOverlay.tsx`, `student/WarningHistoryDrawer.tsx`, `student/CameraDeniedBlocker.tsx`
- **Status & Badges**: `ui/StatusPill.tsx`, `ui/StatusBadge.tsx`, `ui/SeverityBadge.tsx`, `ui/LiveDot.tsx`, `ui/TrustRing.tsx`, `ui/TrustGauge.tsx`
- **Charts & Visualizations**: `ui/StatCard.tsx` (`Sparkline`), `charts/shared/ChartTooltip.tsx` (`useChartTheme`), `admin/AdminTelemetryAnalytics.tsx`, `admin/CircadianHeatmap.tsx`, `admin/AdminOverviewDashboard.tsx` (legacy), `aurora/AuroraBackground.tsx`, `aurora/Logo.tsx`

---

## 5. Hardcoded Light Colors / Raw Hex Audit (`client/src`)

- **Hardcoded Tailwind `white` / `gray` classes (18 occurrences)**:
  - `ResultsAndExportTable.tsx` (`text-gray-600`, `print:bg-gray-100`)
  - `NotificationPanel.tsx` (`bg-white/20 text-white` on unread pill)
  - `RecordingPlayer.tsx` (`bg-white/20`, `bg-white/30`, `bg-white`, `hover:bg-white/10`, `text-white/80`)
  - `NeonButton.tsx` (`bg-white/20` ripple)
  - `StudentExamPage.tsx` (`bg-white` indicator dot)
- **Raw hex literals in TSX (168 occurrences across components/pages)**:
  - `StatCard.tsx` (`#0EA5E9`, `#F43F5E`, `#10B981`, `#F59E0B`)
  - `AdminOverviewDashboard.tsx` (legacy donut/histogram hexes `#0EA5E9`, `#F59E0B`, `#F43F5E`, `#10B981`, `#27272a`, `#e4e4e7`, `#ffffff`, `#09090b`)
  - `AuroraBackground.tsx` (ShaderGradient fallback hexes), `Logo.tsx`, `LiquidMetalLogo.tsx`, `SecurityShield3D.tsx`

---

## 6. Root Cause of the Mini-Chart Black Area Fill (`StatCard.tsx`)

In `client/src/components/ui/StatCard.tsx`:
- `cyan`, `magenta`, `emerald`, and `amber` pass hex strings for `stroke` (`#0EA5E9`, `#F43F5E`, `#10B981`, `#F59E0B`).
- `violet` (used by **Registered Students** on `/admin` and **Warnings Pending** on `/proctor` and `/proctor/audit`) passes:
  - `stroke: 'var(--accent)'`
  - `fill: 'var(--accent-soft)'`
- Inside `Sparkline()` (lines 95–100):
  ```tsx
  <linearGradient id={`grad-${stroke.replace('#', '')}`} x1="0" y1="0" x2="0" y2="1">
    <stop offset="0%" stopColor={fill} stopOpacity="0.8" />
    <stop offset="100%" stopColor={fill} stopOpacity="0.0" />
  </linearGradient>
  <path d={areaD} fill={`url(#grad-${stroke.replace('#', '')})`} />
  ```
- When `stroke === 'var(--accent)'`, the generated gradient ID is **`grad-var(--accent)`**, containing parentheses `(` and `)`.
- In `fill="url(#grad-var(--accent))"`, the unescaped parentheses break SVG `url(#...)` paint-server resolution, so the browser falls back to SVG's default fill color: **solid black (`#000000`)**.
- The other sparklines (`cyan`, `amber`/`orange`, `emerald`, `magenta`) differ because their `stroke` is a hex color (`#...`), producing valid alphanumeric IDs (`grad-0EA5E9`, `grad-F59E0B`, etc.).

---

## 7. Worst Light-Mode Offenders Observed in `/docs/light-mode/baseline-light`

1. **Solid black sparkline fill** on `StatCard` (`accent="violet"`) on `/admin`, `/proctor`, and `/proctor/audit`.
2. **Flat white-on-pale-gray cards & empty states**: `AdminSimulator` (`Simulated Candidates` and `Real-Time Activity Stream` panels), `Live Monitor` empty panel, and `Telemetry & Heatmap` filter bar lack subtle tinted surface separation (`#EEF3F8` / `rgba(79,70,229,0.04)`).
3. **Subtle / low-definition borders**: `#DCE3EB` borders on white `#FFFFFF` cards over `#F5F7FA` appear faint on large tables (`proctor_audit_1440.png`) and sidebar/topbar dividers.
4. **Hardcoded `white` / `gray` utility classes** in `NotificationPanel.tsx`, `ResultsAndExportTable.tsx`, and `RecordingPlayer.tsx`.

---

## 8. Route Verification Checklist (Light & Dark, 1440px & 390px)

- [ ] `/` (`public_root`)
- [ ] `/login` (`auth_login`)
- [ ] `/register` (`auth_register`)
- [ ] `/forgot-password` (`auth_forgot`)
- [ ] `/access-denied` (`auth_denied`)
- [ ] `/home` (`home`)
- [ ] `/admin` (`admin_mission`)
- [ ] `/admin/analytics` (`admin_analytics`)
- [ ] `/admin/exams` (`admin_exams`)
- [ ] `/admin/exams/1` (`admin_exam_detail_1`)
- [ ] `/admin/simulator` (`admin_simulator`)
- [ ] `/admin/students` (`admin_students`)
- [ ] `/proctor` (`proctor_live`)
- [ ] `/proctor/audit` (`proctor_audit`)
- [ ] `/proctor/students` (`proctor_students`)
- [ ] `/student` (`student_dashboard`)
