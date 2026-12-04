# Auth Redesign Phase 8: Mobile & Performance Report (`design/auth-premium`)

- **Date**: 2026-12-04
- **Build**: `vite build` (`2840` modules, `0` TS errors, `0` ESLint errors)
- **Preview Server**: `vite preview --mode test --port 5174`

---

## 1. Phase 1 Baseline vs. Phase 8 Comparison

| Metric | Phase 1 Baseline | Phase 8 Current | Target / Status |
| --- | --- | --- | --- |
| `LoginPage` chunk (raw / gzip) | `15.03 kB` / `4.28 kB` | `16.19 kB` / `4.79 kB` | `+0.51 kB` gzip (adds `RoleSegmentedControl` + 44px mobile touch targets) |
| `AuthLayout` chunk (raw / gzip) | `3.61 kB` / `1.27 kB` | `17.07 kB` / `5.03 kB` | Includes inline hand-built SVG `AuthVisual` (no external raster/image requests) |
| `AuroraShaderCanvas` + R3F | Eagerly mounted when WebGL enabled | Deferred via `requestIdleCallback` + `React.lazy`, **0 bytes loaded on `<= 767px` mobile** | Form interactive before shader loads |
| Desktop `1440x900` Form TTI | `5492ms` *(cold)* | `267ms` *(warm)* | `< 1000ms` (**PASS**) |
| Desktop `1440x900` FCP | `4732ms` *(cold)* | `204ms` *(warm)* | **PASS** |
| Desktop `1440x900` CLS | `0.0005` | `0` | `< 0.05` (**PASS**) |
| Mobile `390x844` Form TTI | `996ms` *(warm)* | `182ms` *(warm)* | `< 1000ms` (**PASS**) |
| Mobile `390x844` FCP | `788ms` *(warm)* | `104ms` *(warm)* | **PASS** |
| Mobile `390x844` CLS | `0.0104` | `0` | `< 0.05` (**PASS**) |
| Mobile `390x844` WebGL `<canvas>` count | `0` | `0` | Static CSS gradient fallback only (**PASS**) |
| Slow 4G (400kbps, 400ms RTT) + 4x CPU | *Not tested* | Form interactive in `7137ms`; login request + `/home` redirect succeeded | Shader does not block auth (**PASS**) |
| Lighthouse CLI | *Not installed* (`NO_LIGHTHOUSE`) | *Not installed* (`NO_LIGHTHOUSE`) | Measured via Chromium `PerformanceObserver` + CDP above |

---

## 2. Responsive Viewport Matrix (`dark` & `light`)

Tested via Playwright across all 8 required widths (`320`, `360`, `390`, `430`, `768`, `1024`, `1366`, `1920`) in both `dark` and `light` themes (`16` runs total):

| Width (px) | Layout Mode | Horizontal Overflow | Inputs / Submit Clipped | Min Role / Submit Height | WebGL Canvas |
| --- | --- | --- | --- | --- | --- |
| `320` | Compact mobile header + form first + minimal mark | None (`false`) | None (`false`) | `44px` / `44px` | `0` |
| `360` | Compact mobile header + form first + minimal mark | None (`false`) | None (`false`) | `44px` / `44px` | `0` |
| `390` | Compact mobile header + form first + minimal mark | None (`false`) | None (`false`) | `44px` / `44px` | `0` |
| `430` | Compact mobile header + form first + minimal mark | None (`false`) | None (`false`) | `44px` / `44px` | `0` |
| `768` | Tablet stacked (`compact` `AuthVisual` above form) | None (`false`) | None (`false`) | `44px` / `44px` | `1` |
| `1024` | Desktop 55/45 split (`full` `AuthVisual`) | None (`false`) | None (`false`) | `44px` / `44px` | `1` |
| `1366` | Desktop 55/45 split (`full` `AuthVisual`) | None (`false`) | None (`false`) | `44px` / `44px` | `1` |
| `1920` | Desktop 55/45 split (`full` `AuthVisual`) | None (`false`) | None (`false`) | `44px` / `44px` | `1` |

---

## 3. Memory Leak & Resource Cleanup Check (50 Route Navigations)

Navigated 50 times across `/?tab=register`, `/forgot-password`, `/access-denied`, `/not-found-404`, and `/` at `1440x900`:
- **Before**: `canvasCount = 1`, `usedJSHeapSize = 15.54 MB`
- **After**: `canvasCount = 1`, `usedJSHeapSize = 16.91 MB`
- **Result**: Zero leaked WebGL canvases (`AuroraProvider` keeps a single persistent canvas across auth routes, pauses on `visibilitychange` / `prefers-reduced-motion` / offscreen, and disposes via React Three Fiber on unmount).
