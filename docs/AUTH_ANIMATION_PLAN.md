# Auth Transition Audit & Implementation Plan

**Branch**: `main`  
**Audit Date**: 2026-12-13  
**Baseline Screenshots**: `docs/auth-animation/baseline/` (`signin`/`register` × `dark`/`light` × `indigo`/`cyan` × `1440`/`1024`/`768`/`390px`)

---

## 1. Current Entry Page Inventory

- **Layout Components**:
  - `client/src/components/layout/AuthLayout.tsx`: responsive 2-column desktop grid (`lg:grid-cols-[1.22fr_1fr]` / `[1fr_1.22fr]`), compact `< lg` mobile/tablet header, footer, `Logo`, `AuthVisual`, `SUPPORTING_POINTS`, `ThemeSunMoonSwitch`, `AccentPicker`.
- **Mode Selection (`Sign in` vs `Create account`)**:
  - Controlled by `activeTab: 'signin' | 'register'` in `client/src/pages/LoginPage.tsx`, synchronized with URL query params (`?tab=signin` / `?tab=register`).
  - `client/src/App.tsx` maps `/` -> `<LoginPage />`, `/login` -> `<Navigate to="/?tab=signin" replace />`, `/register` -> `<Navigate to="/?tab=register" replace />`.
- **Segmented Switch**:
  - `LoginPage.tsx`: 2-column grid with `motion.div` `layoutId="authSegmentedSwitchPill"` (`type: 'spring', stiffness: 450, damping: 35`).
- **Form Components & State**:
  - Controlled React `useState` (no `react-hook-form`) for Sign-in (`email`, `password`, `rememberMe`, `showPassword`) and Register (`fullName`, `regEmail`, `regPassword`, `confirmPassword`, `agreedToTerms`, `showConfirmPassword`), rendered with `FloatingInput` (`client/src/components/ui/FloatingInput.tsx`), `getPasswordStrength`, and inline error `<p>` messages.
- **Role Selector & Demo Chips**:
  - `client/src/components/auth/RoleSegmentedControl.tsx`: `role="radiogroup"` (`ADMIN`, `PROCTOR`, `STUDENT`), keyboard `ArrowLeft`/`ArrowRight`/`Home`/`End` navigation, `layoutId="activeRoleTabPill"`.
  - `ROLE_DEMOS` one-click fill chips in `LoginPage.tsx` (guarded to development/non-prod via `import.meta.env.PROD`).
- **Visual Section**:
  - `Logo` (`static` variant), `<h1>` (`"The future of secure examinations."`), subtitle, `AuthVisual` (`client/src/components/auth/AuthVisual.tsx`, `full` on `lg+`, `compact` on `md`, `minimal` on `<md`), and `SUPPORTING_POINTS` (`Secure assessments`, `Intelligent proctoring`, `Transparent evidence`).
- **ShaderGradient Background & Fallbacks**:
  - `AuroraMotionGate` + `AuroraProvider` in `client/src/components/aurora/AuroraBackground.tsx` lazy-loading `AuroraShaderCanvas.tsx` (single WebGL canvas) with `LightBackdrop.tsx` (`auth` variant) and CSS gradient fallbacks when WebGL or reduced motion disables the shader.
- **Theme & Accent Controls**:
  - `ThemeSunMoonSwitch` (`client/src/components/ui/SunMoonSwitch.tsx`) and `AccentPicker` (`client/src/components/ui/AccentPicker.tsx`) in top-right desktop pill and mobile header.
- **Loader & Error Banner**:
  - `StepBounceLoader` (`client/src/components/ui/StepBounceLoader.tsx`) rendered in `LoginPage.tsx` (`size="sm"`, `delayMs={120}`) during authentication submission.
  - `generalError` alert banner in `LoginPage.tsx` (`AnimatePresence` + `motion.div`, `role="alert"`, `aria-live="polite"`, plus `Retry` action when `dbUnavailable`).
- **Framer Motion & Reduced Motion**:
  - `framer-motion` `^11.15.0` (`client/package.json`).
  - `useReducedMotion()` used in `AuthLayout.tsx`, `LoginPage.tsx`, `AuthVisual.tsx`, and `RoleSegmentedControl.tsx`.
- **Other Auth Screens**:
  - `/forgot-password` (`ForgotPasswordPage.tsx`, linked from `Forgot password?` in the Sign-in form)
  - `/verify-otp` (`VerifyOtpPage.tsx`, navigated after forgot-password email submission)
  - `/reset-password` (`ResetPasswordPage.tsx`, navigated after OTP verification)

---

## 2. Component Map (What Stays vs. What Gets a Wrapper)

| Component / Layer | Role in Transition |
|---|---|
| `AuroraProvider` / `AuroraShaderCanvas` / `LightBackdrop` | **Stays untouched** at app root above `<Routes>` (single WebGL canvas never remounts) |
| `ThemeSunMoonSwitch`, `AccentPicker`, `Logo`, `AuthVisual`, `RoleSegmentedControl`, `FloatingInput`, `StepBounceLoader` | **Stay untouched** (props, exports, tokens, and resting styles unchanged) |
| `AuthLayout` (`client/src/components/layout/AuthLayout.tsx`) | **Layout & motion wrapper**: swaps grid column order on `lg:` in `register` mode, drives `visualControls` and `formControls` (`transform` + `opacity`), and renders transient `clip-path` curved-edge sweep (`auth-curved-wipe`) during transition |
| `LoginPage` (`client/src/pages/LoginPage.tsx`) | **Passes `mode={activeTab}`** to `AuthLayout` and wraps each tab form in a `motion.div` / `motion.form` (`initial={false}` on first paint, `x` + `opacity` on switch) |

---

## 3. Risks & Mitigations

1. **Route remounts dropping form state**: `/login` and `/register` redirect to `/?tab=signin` and `/?tab=register` on the same `<Route path="/" element={<LoginPage />} />` — switching tabs updates `searchParams` with `{ replace: true }` inside the same mounted `LoginPage` instance, preserving state without unmounting.
2. **WebGL canvas remounting**: `AuroraProvider` lives outside `<Routes>` in `App.tsx`, so tab switches never touch the WebGL canvas.
3. **Browser autofill & immediate usability**: No `AnimatePresence mode="wait"` blocking delay; the incoming form mounts immediately at full interactability (`pointer-events: auto`), and `auth-curved-wipe` uses `pointer-events-none`.
4. **Rapid repeated switching**: `useAnimationControls().stop()` + `window.clearTimeout` cancels in-flight sweeps cleanly so the UI always settles on the latest `activeTab`.

---

## 4. Baseline Metrics & Build/Test Snapshot

- **`tsc --noEmit`**: passed (0 errors)
- **`npm run lint`**: passed (0 errors; 2 existing `react-refresh/only-export-components` warnings)
- **`npm run build`**: passed (`LoginPage`: `17.49 kB` / `5.25 kB` gzip; `AuthLayout`: `19.44 kB` / `5.73 kB` gzip; `AuroraShaderCanvas`: `1,053.20 kB` / `264.32 kB` gzip)
- **Auth tests**:
  - `server/tests/otpPasswordReset.integration.test.ts`: `8 passed / 8 total`
  - `client/e2e/authTransition.spec.ts`: `2 passed / 2 total`
- **Measured Browser Baseline (`1440×900`, `indigo`)**:
  - Dark mode: `CLS = 0.0001`, `FCP = 1008 ms`, `domInteractive = 346 ms`
  - Light mode: `CLS = 0.0001`, `FCP = 2252 ms`, `domInteractive = 223 ms`

---

## 5. Phased Execution Plan

- **Phase 1 (Current — Audit)**: Reference spec (`docs/AUTH_ANIMATION_REFERENCE.md`), plan (`docs/AUTH_ANIMATION_PLAN.md`), and 32 baseline screenshots (`docs/auth-animation/baseline/`).
- **Phase 2 (Spec Approval)**: User reviews/approves the motion spec before any further source changes.
- **Phase 3 (Implementation & Tuning)**: Implement or refine the curved-edge morphing boundary and side-swap transition per approved spec.
- **Phase 4 (Verification & Signoff)**: Before/after resting screenshots, frame captures, `tsc`, `lint`, `build`, auth tests, and CLS check.
