# Auth Redesign Phase 1 Baseline (`design/auth-premium`)

- **Branch**: `design/auth-premium` (branched cleanly from `design/aurora-os` with clean working tree)
- **Date**: 2026-12-04

---

## 1. Environment & Dependency Audit

- **Node**: `v22.21.0`
- **React**: `^18.3.1` (`react`, `react-dom`)
- **Vite**: `^7.3.8`
- **TypeScript**: `~5.7.2`
- **Installed Visual/Shader Packages**:
  - `@shadergradient/react`: `^2.4.20` (installed & compatible with React 18 — reuse)
  - `@react-three/fiber`: `^8.18.0` (installed)
  - `three`: `^0.168.0` (installed)
  - `framer-motion`: `^11.15.0` (installed)
  - `lucide-react`: `^0.469.0` (installed; verified `ShieldCheck: true`, `GraduationCap: true`, `MonitorCheck: true`, `MonitorCog: true`, `Monitor: true`)

---

## 2. Public & Auth Inventory

- **Routes (`client/src/App.tsx`)**:
  - `/` -> `LoginPage` (merged Sign in / Create account)
  - `/login` -> `<Navigate to="/?tab=signin" replace />`
  - `/register` -> `<Navigate to="/?tab=register" replace />`
  - `/forgot-password` -> `ForgotPasswordPage`
  - `/verify-otp` -> `VerifyOtpPage`
  - `/reset-password` -> `ResetPasswordPage`
  - `/access-denied` -> `AccessDeniedPage`
  - `*` -> `NotFoundPage`
- **Shared Auth Layout & Components**:
  - `client/src/components/layout/AuthLayout.tsx` (split brand + form shell, `ThemeToggle`, `AccentPicker`, animated `<Logo />`)
  - `client/src/components/auth/AuthProgressSteps.tsx` (3-step reset progress)
  - `client/src/components/ui/FloatingInput.tsx` (form inputs)
  - `client/src/components/ui/ThemeToggle.tsx`, `client/src/components/ui/AccentPicker.tsx`
  - `client/src/pages/LoginPage.tsx` (role tabs, `!import.meta.env.PROD` demo chips, sign-in & registration validation)
  - `client/src/components/aurora/AuroraBackground.tsx` & `AuroraShaderCanvas.tsx` (shared WebGL shader background)

---

## 3. Static Checks & Bundle Size

| Check / Chunk | Result / Size |
| --- | --- |
| `npm --prefix client run typecheck` (`tsc --noEmit`) | **PASS** (`0` errors) |
| `npm --prefix client run lint` | **PASS** (`0` ESLint errors, `1` pre-existing warning in `Skeleton.tsx:16`; strict brand-token check passed) |
| `npm --prefix client run build` | **PASS** (`2838` modules) |
| `LoginPage` chunk | `15.03 kB` (`4.28 kB` gzip) |
| `AuthLayout` chunk | `3.61 kB` (`1.27 kB` gzip) |
| `ForgotPasswordPage` chunk | `4.55 kB` (`2.03 kB` gzip) |
| `VerifyOtpPage` chunk | `8.62 kB` (`3.30 kB` gzip) |
| `ResetPasswordPage` chunk | `9.95 kB` (`3.14 kB` gzip) |
| `AccessDeniedPage` chunk | `2.08 kB` (`0.96 kB` gzip) |
| `NotFoundPage` chunk | `1.57 kB` (`0.75 kB` gzip) |

---

## 4. Sign-In Runtime Baseline (`vite preview --mode test`)

| Viewport | Form TTI (`input[type="email"]`) | FCP | CLS (`layout-shift`) |
| --- | --- | --- | --- |
| `1440x900` *(cold headless startup)* | `5492ms` | `4732ms` | `0.0005` |
| `390x844` *(warm)* | `996ms` | `788ms` | `0.0104` |

- **Auth Playwright Run (`authLayoutMerged.spec.ts` + `otpPasswordReset.spec.ts`)**: `2 passed, 10 failed` (`authLayoutMerged` failed 3 tests expecting pre-Aurora headline `"Mission Control for"`; `otpPasswordReset` failed 7 tests because MySQL at `127.0.0.1:3306` was offline during the run).

---

## 5. Background "Television Static" Grain Source

- **Exact Source**: `client/src/components/aurora/AuroraShaderCanvas.tsx:90` passes `grain={grain}` into `@shadergradient/react`'s `<ShaderGradient />` component. When `AuroraBackground.tsx` sets `grain="on"` on `cinematic` routes (`/`, `/forgot-password`, `/verify-otp`, `/reset-password`), the WebGL fragment shader renders high-frequency animated noise that looks like television static.
