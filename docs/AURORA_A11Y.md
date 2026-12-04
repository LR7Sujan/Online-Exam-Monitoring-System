# Aurora OS Accessibility & Responsive Audit (`AURORA_A11Y.md`)

Verified with `@axe-core/playwright` (`wcag2a`, `wcag2aa`) and horizontal-overflow checks across `360`, `390`, `768`, `1024`, `1366`, `1440`, and `1920px` in both **Midnight Aurora (dark)** and **Crystal Aurora (light)** themes.

## 1. Fixes Applied

| Issue | Where | Fix |
| --- | --- | --- |
| Missing skip-to-content link | `AppShell.tsx`, `AuthLayout.tsx` | Added `sr-only focus:not-sr-only` skip link targeting `#main-content` |
| Scrollable table/heatmap regions without keyboard focus | `LandingPage.tsx`, `AdminOverviewDashboard.tsx`, `CircadianHeatmap.tsx`, `StudentAuditListPage.tsx`, `ReviewQueueTable.tsx` | Added `tabIndex={0}`, `role="region"`, and descriptive `aria-label` on `overflow-x-auto` containers |
| `aria-required-children` on category breakdown | `AdminOverviewDashboard.tsx` | Removed `role="list"` from container wrapping `<button>` children |
| Unlabeled filter `<select>`, range `<input>`, and row `<input type="checkbox">` controls | `StudentAuditListPage.tsx`, `ReviewQueueTable.tsx` | Added explicit `aria-label` attributes to every search, filter, range, and checkbox input |
| Light/dark AA color contrast on active toggle pills, `DRAFT` status badge, and trust-after percentages | `AdminOverviewDashboard.tsx`, `ExamLifecycleModals.tsx`, `ReviewQueueTable.tsx` | Switched active pills to `bg-accent text-accent-foreground`, `DRAFT` badge to `text-amber-800 dark:text-amber-300`, and trust percentages to `text-*-700 dark:text-*-400` |

## 2. Verification Summary

- **Viewports Tested**: `360×800`, `390×844`, `768×1024`, `1024×768`, `1366×768`, `1440×900`, `1920×1080` across `/`, `/home`, `/admin`, `/admin/exams`, `/admin/students`, `/proctor`, `/proctor/audit`, and `/student` in both dark and light themes — **0 horizontal overflow**.
- **Axe WCAG 2.0 AA Scan**: **0 violations** across all tested routes in both themes.
- **Screenshots**: Saved in `/docs/aurora-screenshots/` (`1440px` and `390px`, dark & light).
