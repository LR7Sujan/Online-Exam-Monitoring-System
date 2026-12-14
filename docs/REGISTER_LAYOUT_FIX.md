# Create Account (`?tab=register`) Layout & Transition Root-Cause Report

**Date**: 2026-12-13  
**Branch**: `main`  
**Environment**: TEST (`http://localhost:5174`, `exam_monitoring_test`)

---

## 1. Diagnosis (Step 1 Evidence)

1. **Three-way check (`1920×1080`, `1440×900`, `1366×768`, `1024×768`, `768×1024`, `390×844`)**:
   - **(a) Deep link `/?tab=register`**, **(b) Sign in → Create account click**, and **(c) Back/Forward** were measured across desktop widths (`1920`, `1440`, `1366`, `1024`).
   - At desktop widths `>= 1024px`, the grid computed `gridTemplateColumns` as `[1fr_1.22fr]` (`499px / 609px` at `1440px`) with `form` `order: 1` (`left: 139px`) and `visual` `order: 2` (`left: 719px`), `scrollHeight === innerHeight`.
   - **Two bugs found**:
     1. **Tablet / narrow-desktop stacking (`768px–1023px`, `< lg`)**: In `AuthLayout.tsx`, the `visual` section (`hidden md:flex`) preceded the `form` section in DOM order without an `< lg` `order` override. At `768px`, the `The future of secure examinations.` heading and `AuthVisual` illustration rendered **above** the Create account form (`docs/auth-animation/baseline/register_768_dark_indigo.png`), pushing the registration form card down to the bottom center.
     2. **React StrictMode timer cancellation & history Back/Forward**:
        - In `AuthLayout.tsx`, `useEffect` scheduled `setTimeout` inside the same `prevModeRef.current !== mode` effect. Under React 18 StrictMode double-invocation, if `mode` changed on mount/sync, cleanup cleared the timer while `prevModeRef.current === mode` caused the second run to return early, leaving `transitionState` (`auth-curved-wipe`) non-null.
        - `LoginPage.tsx` called `setSearchParams(..., { replace: true })`, overwriting browser history on tab switches so Back/Forward could not step cleanly between `signin` and `register`.

---

## 2. Fix Applied (Step 2)

- **[AuthLayout.tsx](file:///d:/Online-Exam-Monitoring-System-main/client/src/components/layout/AuthLayout.tsx)**:
  - Split the `transitionState` auto-clear timer into its own `useEffect([transitionState])` so React StrictMode double-invocation never cancels the clear timer without rescheduling, and explicitly snaps `visualControls.set({ x: 0, opacity: 1 })` / `formControls.set({ x: 0, opacity: 1 })` + resets `willChange` to `'auto'` when settled.
  - On `< lg` (`< 1024px`) in `mode === 'register'`, applied `order-1` to `auth-form-section` and `order-2` to `auth-visual-section`, and hid the `compact` `AuthVisual` illustration above the form so the registration form appears **first and compact** with no large decorative image above it.
- **[LoginPage.tsx](file:///d:/Online-Exam-Monitoring-System-main/client/src/pages/LoginPage.tsx)**:
  - Updated `handleTabSwitch` to push `?tab=signin` / `?tab=register` without `replace: true` so browser **Back** and **Forward** navigate and animate cleanly between Sign in and Create account.

---

## 3. Verification (Step 3 & 4)

- Verified via [authTransition.spec.ts](file:///d:/Online-Exam-Monitoring-System-main/client/e2e/authTransition.spec.ts):
  - Fresh load of `/?tab=register` and `/register` at `1920`, `1440`, `1366`, `1024`, `768`, and `390px` in `dark` and `light` with `indigo` and `cyan` accents.
  - `5×` round-trip transitions, browser Back/Forward, reload in `register` mode, `10×` rapid toggles, computed `transform: none` & `clipPath: none` after settle, `0` stray `auth-curved-wipe`, `prefers-reduced-motion: reduce`, and live candidate registration + login in TEST env.
  - Screenshots saved in `docs/auth-animation/after/`.
