# Aurora OS UI Replacements (`AURORA_REPLACEMENTS.md`)

Summary of legacy UI tokens, components, and patterns removed or replaced during the Aurora OS migration on branch `design/aurora-os`.

## 1. Theme & Token Replacements

| Legacy Pattern / File | Aurora Replacement | Notes |
| --- | --- | --- |
| Cream/beige light surfaces & `dark:bg-[#0c0d14]` / `dark:bg-[#12131d]` / `dark:bg-[#0f1019]` | Midnight Aurora (`#050810` / `#0B1220` / `#111827`) & Crystal Aurora (`#F5F7FA` / `#FFFFFF` / `#EDF2F7`) CSS tokens (`bg-background`, `bg-surface`, `bg-surface-2`) | Zero legacy raw-hex Tailwind arbitrary classes remain (`check_brand_tokens.mjs --strict` passes) |
| Hardcoded `indigo` / `violet` / `fuchsia` / `slate` / `border-white` classes | Semantic `--accent` / `--brand` / `--border` tokens | Contrast-verified in both dark & light themes |
| Tailwind `bg-surface/*` opacity modifiers on hex CSS variables | `bg-surface`, `bg-surface-2`, or `bg-[color-mix(in_srgb,var(--surface)_92%,transparent)]` | Prevents transparent fallback in Tailwind v3 |

## 2. Component & Shell Replacements

| Legacy UI | Aurora Replacement | Files |
| --- | --- | --- |
| Static canvas network / solid page backgrounds | Shared lazy-loaded `AuroraProvider` + `AuroraBackground` (`cinematic`, `ambient`, `subtle`, `focus` intensities + CSS fallback) | `client/src/components/aurora/AuroraBackground.tsx`, `AuroraShaderCanvas.tsx` |
| Legacy shield icon & text mark | Shared `<Logo variant="animated" | "static" />` metallic liquid-metal shield + SVG favicon | `client/src/components/aurora/Logo.tsx`, `LiquidMetalLogo.tsx`, `client/public/favicon.svg` |
| Legacy auth & landing hero cards | `AuthLayout` + `LoginPage` merged card, `LandingPage` 5-section layout with lazy `SecurityShield3D` (`@react-three/fiber`), `AccessDeniedPage`, restyled `NotFoundPage` & `RouteErrorBoundary` | `client/src/pages/LandingPage.tsx`, `LoginPage.tsx`, `AccessDeniedPage.tsx`, `NotFoundPage.tsx`, `RouteErrorBoundary.tsx` |
| Legacy shell surfaces & headers | Aurora Glass `AppShell`, `PageHeader`, `SidebarStatusCard`, `CommandPalette`, `NotificationPanel` | `client/src/components/layout/AppShell.tsx`, `PageHeader.tsx`, `SidebarStatusCard.tsx`, `CommandPalette.tsx` |
| Ad-hoc Framer Motion transitions | Centralized `client/src/lib/motion.ts` + `AuroraMotionGate` + `MotionPrimitives.tsx` + global `Reduce Effects` toggle | `client/src/lib/motion.ts`, `MotionPrimitives.tsx`, `docs/AURORA_MOTION.md` |
