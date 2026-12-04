# Aurora OS Visual Migration Checklist (`design/aurora-os`)

> **Rule:** Keep all component names, props, exports, route URLs, API contracts, hooks, stores, and proctoring logic intact.

---

## 1. Routes by Role (with GPU-Quiet Markers)

### Public & Auth Routes
- [ ] `/` — `LoginPage` (`client/src/pages/LoginPage.tsx`, `client/src/components/layout/AuthLayout.tsx`)
- [ ] `/login` — Redirect to `/?tab=signin`
- [ ] `/register` — Redirect to `/?tab=register`
- [ ] `/forgot-password` — `ForgotPasswordPage` (`client/src/pages/auth/ForgotPasswordPage.tsx`)
- [ ] `/verify-otp` — `VerifyOtpPage` (`client/src/pages/auth/VerifyOtpPage.tsx`)
- [ ] `/reset-password` — `ResetPasswordPage` (`client/src/pages/auth/ResetPasswordPage.tsx`)
- [ ] `*` — `NotFoundPage` (`client/src/pages/NotFoundPage.tsx`)

### Authenticated Shared Routes
- [ ] `/home` — `LandingPage` (`client/src/pages/LandingPage.tsx`)
- [ ] `/styleguide/*` — `StyleguideLayout` + 13 sections (`client/src/pages/styleguide/`)

### Student Routes
- [ ] `/student` — `StudentDashboardPage` (`client/src/pages/StudentDashboardPage.tsx`)
- [ ] `/student/session/:sessionId` — `StudentExamPage` (`client/src/pages/StudentExamPage.tsx`) **[GPU-QUIET: MediaPipe + camera + mic + recording]**
- [ ] `/student/results/:sessionId` — `StudentResultPage` (`client/src/pages/StudentResultPage.tsx`)

### Proctor Routes
- [ ] `/proctor` — `ProctorDashboardPage` (`client/src/pages/ProctorDashboardPage.tsx`) **[GPU-QUIET: Live Monitor polling + video/snapshot telemetry]**
- [ ] `/proctor/audit` — `ProctorDashboardPage` (`initialTab="audit"`)
- [ ] `/proctor/students` — `StudentAuditListPage` (`client/src/pages/StudentAuditListPage.tsx`)
- [ ] `/proctor/students/:id` — `StudentProfilePage` (`client/src/pages/StudentProfilePage.tsx`)
- [ ] `/proctor/students/:id/exams/:sessionId` — `ExamScorecardPage` (`client/src/pages/ExamScorecardPage.tsx`)
- [ ] `/recordings/:recordingId` — `RecordingPlayerPage` (`client/src/pages/RecordingPlayerPage.tsx`) **[GPU-QUIET: Video playback + seeking + 2x speed]**

### Admin Routes
- [ ] `/admin` — `AdminDashboardPage` (`client/src/pages/AdminDashboardPage.tsx`)
- [ ] `/admin/exams` — `AdminDashboardPage` (`initialTab="exams"`)
- [ ] `/admin/exams/:id` — `ExamDetailPage` (`client/src/pages/admin/ExamDetailPage.tsx`)
- [ ] `/admin/analytics` — `AdminDashboardPage` (`initialTab="analytics"`)
- [ ] `/admin/simulator` — `SimulatorPage` (`client/src/pages/SimulatorPage.tsx`)
- [ ] `/admin/students` — `StudentAuditListPage` (`client/src/pages/StudentAuditListPage.tsx`)
- [ ] `/admin/students/:id` — `StudentProfilePage` (`client/src/pages/StudentProfilePage.tsx`)
- [ ] `/admin/students/:id/exams/:sessionId` — `ExamScorecardPage` (`client/src/pages/ExamScorecardPage.tsx`)

---

## 2. Shared Components, Layouts, Modals, Tables, Charts & Tokens

### Layouts & Navigation
- [ ] `client/src/components/layout/AppShell.tsx`
- [ ] `client/src/components/layout/AuthLayout.tsx`
- [ ] `client/src/components/layout/CommandPalette.tsx`
- [ ] `client/src/components/layout/SidebarStatusCard.tsx`
- [ ] `client/src/components/ui/Navbar.tsx`

### Core UI Primitives & Feedback States
- [ ] `client/src/components/ui/GlassCard.tsx`
- [ ] `client/src/components/ui/NeonButton.tsx`
- [ ] `client/src/components/ui/Modal.tsx` (Portal overlay)
- [ ] `client/src/components/ui/Drawer.tsx` (Portal overlay)
- [ ] `client/src/components/ui/OverlayPanel.tsx`
- [ ] `client/src/components/ui/AnimatedTable.tsx`
- [ ] `client/src/components/ui/StatCard.tsx`
- [ ] `client/src/components/ui/StatusBadge.tsx`
- [ ] `client/src/components/ui/StatusPill.tsx`
- [ ] `client/src/components/ui/SeverityBadge.tsx`
- [ ] `client/src/components/ui/TrustRing.tsx` & `TrustGauge.tsx`
- [ ] `client/src/components/ui/FloatingInput.tsx`
- [ ] `client/src/components/ui/Tabs.tsx`
- [ ] `client/src/components/ui/ToggleSwitch.tsx`
- [ ] `client/src/components/ui/Toast.tsx`
- [ ] `client/src/components/ui/Skeleton.tsx` (loading state)
- [ ] `client/src/components/ui/EmptyState.tsx` (empty state)
- [ ] `client/src/components/ui/RouteErrorBoundary.tsx` (error state)
- [ ] `client/src/components/ui/EvidenceImage.tsx`
- [ ] `client/src/components/ui/LiveDot.tsx`
- [ ] `client/src/components/ui/AccentPicker.tsx`
- [ ] `client/src/components/ui/ThemeToggle.tsx`
- [ ] `client/src/components/ui/CanvasNetworkBg.tsx` & `ParticleBurst.tsx`

### Role-Specific Feature Components
- [ ] Admin: `AdminOverviewDashboard.tsx`, `CircadianHeatmap.tsx`, `ExamLifecycleModals.tsx`, `ExamWizardModal.tsx`, `ResultsAndExportTable.tsx`, `UsersManagerTable.tsx`, `ViolationRulesManager.tsx`
- [ ] Proctor: `EmergencyBanner.tsx`, `KpiStrip.tsx`, `LiveFeedSidebar.tsx`, `ReviewQueueTable.tsx`, `StudentDetailDrawer.tsx`, `StudentTile.tsx`, `TimeExtensionRequestsDrawer.tsx`
- [ ] Student: `CameraDeniedBlocker.tsx`, `FullscreenExitOverlay.tsx`, `PreExamChecklistModal.tsx`, `TimeExtensionModal.tsx`, `ViolationWarningOverlay.tsx`, `WarningHistoryDrawer.tsx`
- [ ] Recording: `RecordingPlayer.tsx` **[GPU-QUIET]**
- [ ] Notifications & Charts: `NotificationPanel.tsx`, `StudentMessages.tsx`, `ChartTooltip.tsx`, `useChartTheme.ts`

### Theme Providers, Tokens, CSS & Animation
- [ ] `client/src/context/ThemeContext.tsx`
- [ ] `client/src/context/AccentContext.tsx`
- [ ] `client/src/index.css`
- [ ] `client/src/styles/accents.css`
- [ ] `framer-motion` (`^11.15.0`, wrapped with `<MotionConfig>` in `App.tsx`)

---

## 3. Component Mapping Table (Aurora OS)

| Old Component (`client/src/...`) | Aurora Replacement | Approach |
| --- | --- | --- |
| `components/ui/GlassCard.tsx` | Aurora Surface Card (solid token border, no backdrop-blur) | Restyle in place (keep `GlassCard` export & props) |
| `components/ui/NeonButton.tsx` | Aurora Action Button (solid accent/status, no neon glow) | Restyle in place (keep `NeonButton` export & props) |
| `components/layout/AuthLayout.tsx` | Aurora Auth Split Layout (no blobs, no fake testimonial) | Restyle in place (keep `AuthLayout` export & props) |
| `components/layout/AppShell.tsx` | Aurora Shell (token borders, clean sidebar & topbar) | Restyle in place (keep `AppShell` export & props) |
| `components/landing/FeatureBento.tsx` | Aurora Capabilities Grid (no glow orbs, no icon squares) | Restyle in place (keep `FeatureBento` export) |
| `components/landing/MockDashboardCard.tsx` | Aurora Sample Preview (`Sample data` labeled, static) | Restyle in place (keep `MockDashboardCard` export) |
| `components/ui/Modal.tsx` & `Drawer.tsx` | Aurora Portal Overlays (`createPortal`, token borders) | Restyle in place (keep exports & props) |
| `components/ui/TrustRing.tsx` & `TrustGauge.tsx` | Aurora Trust Score Visualization (GPU-quiet friendly) | Restyle in place (keep exports & props) |

---

## 4. Frontend Dependencies (`client/package.json`)

- **Runtime**: `@mediapipe/face_detection` (`^0.4.1646425229`), `@mediapipe/tasks-vision` (`^1.2.3`), `@tanstack/react-query` (`^5.62.16`), `axios` (`^1.21.1`), `cmdk` (`^1.1.1`), `framer-motion` (`^11.15.0`), `geist` (`^1.9.2`), `lucide-react` (`^0.469.0`), `pusher-js` (`^8.6.0`), `react` (`^18.3.1`), `react-dom` (`^18.3.1`), `react-router-dom` (`^7.1.1`), `recharts` (`^2.15.0`), `sonner` (`^2.0.8`), `zustand` (`^5.0.2`).
- **Dev**: `@axe-core/playwright` (`^4.14.1`), `@eslint/js` (`^9.17.0`), `@playwright/test` (`^1.65.0`), `@types/react` (`^18.3.18`), `@types/react-dom` (`^18.3.5`), `@vitejs/plugin-react` (`^4.3.4`), `autoprefixer` (`^10.4.20`), `eslint` (`^9.17.0`), `eslint-plugin-react-hooks` (`^5.1.0`), `eslint-plugin-react-refresh` (`^0.4.16`), `postcss` (`^8.4.49`), `prettier` (`^3.4.2`), `tailwindcss` (`^3.4.17`), `typescript` (`^5.7.2`), `typescript-eslint` (`^8.19.0`).

---

## 5. Generic / Leftover Pattern Inventory

- **Decorative gradients**: `LandingPage.tsx`, `AuthLayout.tsx`, `MockDashboardCard.tsx`, `NeonButton.tsx`, `LoginPage.tsx`, `StudentExamPage.tsx`, `StudentResultPage.tsx`, `Navbar.tsx`.
- **Glows / neon shadows & blurs**: `AuthLayout.tsx` (`aurora-backdrop`, `blur-3xl`), `FeatureBento.tsx` (`blur-2xl`), `NotFoundPage.tsx` (`blur-3xl`), `GlassCard.tsx` (`backdrop-blur-xl`), `StudentExamPage.tsx` (`shadow-[inset_...]`), `accents.css` (`--accent-glow`).
- **Fake statistics**: `LandingPage.tsx` (`99.98%`, `< 20ms`, `100%`, `0`), `AuthLayout.tsx` (`99.98%`, `50,000+`, `Sub-20ms`), `MockDashboardCard.tsx` (`1436`, `98.6%`, `13ms ws`, `99.4%`).
- **Fake testimonials**: `AuthLayout.tsx` (`Dr. Elena Vance — Chief Academic Officer`).
- **Buzzwords**: `Zero-Trust`, `Mission Control`, `orchestration` across `LandingPage.tsx`, `AuthLayout.tsx`, `FeatureBento.tsx`, `LoginPage.tsx`, `NotFoundPage.tsx`, `ProctorDashboardPage.tsx`, `StudentProfilePage.tsx`, `Navbar.tsx`, `LoadingEmptySection.tsx`.
- **ALL-CAPS mono labels**: `uppercase` + `font-mono` in `AdminDashboardPage.tsx`, `LandingPage.tsx`, `LoginPage.tsx`, `NotFoundPage.tsx`, `ProctorDashboardPage.tsx`, `SimulatorPage.tsx`, `StudentDashboardPage.tsx`, `StudentExamPage.tsx`, `StudentResultPage.tsx`, `MockDashboardCard.tsx`, `AuthLayout.tsx`.
- **Emoji**: `ViolationRulesManager.tsx` (`💡`), `SimulatorPage.tsx` (`🔥`).
- **Repeated identical cards**: `LandingPage.tsx` (`STEPS` 3-card row, `VIOLATION_MATRIX` 6-card grid), `FeatureBento.tsx` (4 uniform cards).
