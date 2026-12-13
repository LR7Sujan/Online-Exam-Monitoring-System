# Client-Wide Numeric Display & Clipping Audit

**Date**: 2026-12-12  
**Environment**: TEST (`http://localhost:5174`, `exam_monitoring_test`)  
**Scanner**: `client/e2e/numericAudit.spec.ts` (4 viewports: `1440×900`, `1024×800`, `768×900`, `390×844` × `dark` & `light` across Admin, Proctor, and Student routes)  
**Screenshots**: `docs/numeric/before/`

---

## 1. Executive Summary
- **Total raw DOM hits across all routes/viewports/themes**: `914` (`107` unique groups; `25` non-exam-title groups).
- **Numeric `<input>` / Stepper clipping**: **0 remaining clipping offenders** in the automated scan after the `QuantityStepperInput` (`min-w-[68px]`) & `SimulatorPage` (`lg:grid-cols-3`) fix; however, `StudentAuditListPage.tsx` still uses two raw `w-14` (`56px`) `<input type="number">` fields for Trust Range (`0–100%`).
- **True Numeric Text Offenders**: Concentrated in `AdminDashboardPage.tsx` where penalty points `(-15 pts)`, trust percentages `(Trust 20%)`, and day windows `(7d)` are placed at the end of `truncate` containers (`165px–171px` wide, `scrollWidth 203px–444px`), causing the numbers themselves to be ellipsized.
- **Non-offending numeric components verified**: `StatCard` KPI values (`80`, `86`, `100`), `TrustRing` center percentages (`100%`, `95%`), Donut chart center (`10 ALERTS`), `QuantityStepperInput` (`2.0x`, `12`), and `Pagination` controls all fit without clipping across `1440`, `1024`, `768`, and `390px`.

---

## 2. Automated Scan Offender Table (Real Measurements)

| Route | Element / Sample Text | File | Symptom | Widths (`clientW / scrollW` px) | Viewports | Cause | Screenshot |
|---|---|---|---|---|---|---|---|
| `/admin` | `div.truncate`: `"Tab / Window Switch (-15 pts)"` | `client/src/pages/AdminDashboardPage.tsx` | `TEXT_ELLIPSIS` (cuts off `(-15 pts)`) | `171 / 380` | `1440`, `1024`, `390` | Penalty placed inside single-line `truncate` title/subtitle instead of separate `shrink-0` numeric badge | `ADMIN_admin_390_dark.png` |
| `/admin` | `div.truncate`: `"Session terminated (Trust 20%)"`, `"(Trust 35%)"` | `client/src/pages/AdminDashboardPage.tsx` | `TEXT_ELLIPSIS` (cuts off `(Trust 20%)`) | `165 / 444` | `1440`, `1024`, `390` | Trust % embedded at end of `truncate` string | `ADMIN_admin_1440_light.png` |
| `/admin` | `div.truncate`: `"Flagged / disqualified students (7d)"` | `client/src/pages/AdminDashboardPage.tsx` | `TEXT_ELLIPSIS` (cuts off `(7d)`) | `51 / 203` | `1024`, `390` | Window `(7d)` inside `truncate` container squeezed to `51px` | `ADMIN_admin_390_dark.png` |
| `/home` | `div.truncate`: `"No face in frame for 5 seconds"` | `client/src/pages/LandingPage.tsx` | `TEXT_ELLIPSIS` | `114 / 173` | `1024` | `truncate` on sample preview event row | — |
| `/admin/exams/1` | `span.truncate.max-w-xs`: `"CS-401: Distributed Database Systems & ACID Internals"` | `client/src/pages/admin/ExamDetailPage.tsx` | `TEXT_ELLIPSIS` | `320 / 382` | All 4 | Long exam title truncated by `max-w-xs` (paper code/numbers unaffected) | `ADMIN_admin_exams_1_1440_dark.png` |
| `/admin/analytics` | `td.truncate.max-w-[140px]`: exam titles; `div.truncate.max-w-[160px]`: test emails | `client/src/pages/AdminDashboardPage.tsx` | `TEXT_ELLIPSIS` | `140 / 250–402`, `160 / 192–258` | All 4 | Intentional table column `max-w-[140px]` / `max-w-[160px]` truncation on titles/emails | `ADMIN_admin_analytics_1440_dark.png` |
| `/proctor/audit` | `td.truncate.max-w-xs`: `"CS-401: Distributed Database Systems & ACID Internals"` | `client/src/pages/ProctorDashboardPage.tsx` | `TEXT_ELLIPSIS` | `320 / 410` | All 4 | Intentional `max-w-xs` truncation on exam title cell | `PROCTOR_proctor_audit_1440_dark.png` |
| `/admin/students/:id/exams/:sessionId`, `/proctor/students/:id/exams/:sessionId` | `h1.truncate`, `p.truncate`, `span.truncate.max-w-[220px]` | `client/src/pages/ExamScorecardPage.tsx` | `TEXT_ELLIPSIS` | `110–344 / 328–725` | All 4 | Long timestamped test exam titles truncated cleanly; score/rank/trust KPIs unclipped | `ADMIN_admin_students_4_exams_91392_390_dark.png` |
| `/admin/simulator` | `span.sr-only`: `"Candidates 12 students"`, `"Speed 2.0 times"` | `client/src/components/ui/QuantityStepperInput.tsx` | `TEXT_CLIPPED` (`cw=1`) | `1 / 119–171` | All 4 | Screen-reader `sr-only` utility class (`1px × 1px` intentional off-screen clip) — **false positive**, not visible UI | `ADMIN_admin_simulator_1440_dark.png` |

---

## 3. Static Codebase Inventory (Shared Components & Numeric Controls)

| Component / Pattern | File | Longest Usual Value | Min Width / Layout Behavior | Status |
|---|---|---|---|---|
| `QuantityStepperInput` | `client/src/components/ui/QuantityStepperInput.tsx` | `"5.0x"`, `"600"`, `"100"` | `min-w-[68px]` input + `shrink-0` wrapper (`44px` buttons optional) | **Safe** (fixed) |
| `StatCard` | `client/src/components/ui/StatCard.tsx` | `"1,436"`, `"100%"`, `"+12.5%"` | Fluid card grid, `tabular-nums`, no fixed narrow width on number | **Safe** |
| `TrustRing` | `client/src/components/ui/TrustRing.tsx` | `"100%"` | SVG ring with centered absolute label | **Safe** |
| Trust Range `<input type="number">` | `client/src/pages/StudentAuditListPage.tsx:233,246` | `"100"` (`0–100%`) | `w-14 h-8` (`56px` fixed width) | **Watch** (fits 3 digits at `56px`, but lacks `QuantityStepperInput` steppers & `min-w`) |
| `Pagination` | `client/src/pages/StudentAuditListPage.tsx:500+` | `"Page 10 of 25"` | Flex wrap row | **Safe** |
| Exam Timer / Countdown | `client/src/pages/StudentExamPage.tsx` | `"00:59:59"` | `font-mono tabular-nums`, unclipped | **Safe** |
| Notification Badge (`9+`) | `client/src/components/layout/AppShell.tsx` | `"9+"` | Absolute pill on bell icon | **Safe** |

---

## 4. Shared Components Responsible
1. **`AdminDashboardPage.tsx` activity / attention rows**: Mixing variable-length text with trailing numeric metrics (`(-15 pts)`, `(Trust 20%)`, `(7d)`) inside a single `truncate` node causes the numeric suffix to disappear first on narrow cards/viewports. Separating the numeric metric into a `shrink-0 tabular-nums` badge/pill prevents numeric loss.
2. **`StudentAuditListPage.tsx` raw `w-14` `<input type="number">`**: Uses legacy `w-14` (`56px`) raw number inputs instead of `QuantityStepperInput`.
3. **`QuantityStepperInput.tsx` (previously fixed)**: Was missing `min-w-[68px]` and `shrink-0`, which caused `clientW: 0` when placed in narrow flex rows.

---

## 5. Phase 3 Fix Verification & Sign-off

**Verified**: 2026-12-13 (`NUMERIC_AUDIT_PHASE=after`, `docs/numeric/after/`, `docs/numeric/audit_findings_after.json`)

- [x] **Simulator**: Speed Multiplier (`0.5x–5.0x`) & Candidates (`1–60`) migrated to `SliderField` -> `Stepper` -> `NumberField` with live readouts and end-aligned ticks (`client/src/pages/SimulatorPage.tsx`).
- [x] **Exam Wizard & Exam Detail / Rules / Extra-Time**: `QuantityStepperInput.tsx` updated to delegate directly to `Stepper` (`NumberField` with `computeNumberFieldMinCh`, 44px buttons, `tabular-nums`, `shrink-0`, wheel disabled, ArrowUp/Down), covering `ExamWizardModal`, `ExamDetailPage`, `ViolationRulesManager`, `TimeExtensionModal`, and `TimeExtensionRequestsDrawer`.
- [x] **Filters (Trust Range)**: `StudentAuditListPage.tsx` Trust Range (`0–100%`) migrated from raw `w-14` `<input type="number">` to `RangeInput` (`NumberField` pair).
- [x] **Dashboards & Mission Overview**: `AdminMissionOverview.tsx` split `(-15 pts)` and `(Trust 20%)` into separate `shrink-0 font-mono tabular-nums whitespace-nowrap` badges beside truncated labels, and removed `truncate` from `(7d)` attention item labels so `(7d)` is never ellipsized.
- [x] **Charts**: `AdminOverviewDashboard.tsx` and `AdminTelemetryAnalytics.tsx` updated `AreaChart` and `BarChart` `margin.left` from `-20` to `0` with `tickFormatter` (`>= 1000` -> `1.2k`) on `<YAxis>` so Y-axis ticks are never clipped.
- [x] **Badges & Counters**: `CountBadge.tsx` and `AppShell.tsx` use `min-w-[18px] px-1` with `99+` cap and `tabular-nums`.
- [x] **Exam HUD & Recording Timers**: `StudentExamPage.tsx` exam countdown (`data-testid="exam-timer"`) and `REC` timer use `font-mono tabular-nums whitespace-nowrap`; `RecordingPlayer.tsx` uses `font-mono tabular-nums`.
- [x] **Automated Scan Result (`audit_findings_after.json`)**: `Inputs: 0` clipping offenders across all routes/viewports/themes; `(-15 pts)`, `(Trust 20%)`, and `(7d)` `TEXT_ELLIPSIS` offenders on `/admin` reduced to `0`.
