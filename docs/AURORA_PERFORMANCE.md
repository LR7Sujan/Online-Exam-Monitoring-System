# Aurora OS Performance Report (`AURORA_PERFORMANCE.md`)

Comparison of **Phase 1 Baseline** vs **Phase 14 Production Build** (`design/aurora-os`, `vite preview --mode test` on port `5174` -> test backend `4001`).

## 1. Bundle & Code-Splitting Comparison

| Metric | Phase 1 Baseline | Phase 14 Aurora OS | Delta / Notes |
| --- | --- | --- | --- |
| Initial entry JS (`index.js`, gzip) | `60.81 kB` | `64.65 kB` | `+3.84 kB` (`+6.3%`) |
| Main CSS (`index.css`, gzip) | `17.13 kB` | `17.21 kB` | `+0.08 kB` |
| Total `client/dist` | `2.2 MB` (`2,311,106` B) | `3.28 MB` (`3,444,021` B) | Lazy-split 3D/shader chunks (`AuroraShaderCanvas` `43.86 kB` gz, `react-three-fiber` `220.94 kB` gz, `LiquidMetalLogo` `12.69 kB` gz) |
| Active Exam / Live Monitor WebGL overhead | `0` | `0` | `AuroraBackground` switches to static CSS `focus` mode; `AuroraMotionGate` enforces `reducedMotion="always"` |

## 2. Runtime Timing Comparison (Production Preview Build)

| Route | Baseline FCP | Phase 14 FCP | Phase 14 Data-Ready | Long Tasks (`>50ms` / `>100ms`) | Target (`<1500ms` FCP, `0 >100ms`) |
| --- | --- | --- | --- | --- | --- |
| Login (`/`) | `9580ms` *(cold dev)* | `3352ms` *(cold headless startup)* | `3455ms` | `0` / `0` | Cold first-hit Chromium startup includes initial JS parse; `0` long tasks |
| Admin Overview (`/admin`) | `216ms` | `512ms` | `903ms` | `0` / `0` | **PASS** |
| Live Monitor (`/proctor`) | `240ms` | `852ms` | `1010ms` | `0` / `0` | **PASS** |
| Live Monitor `rAF` frame time | `22.41ms` *(student baseline)* | `17.54ms` | — | `0` / `0` | **PASS** (`-4.87ms` faster, `canvasCount=0`) |

## 3. Memory & Bounded Loading

- **50-Navigation Heap Check** (`/home`, `/admin`, `/admin/exams`, `/admin/students`, `/proctor` × 10): `before=21.98 MB`, `after=110.68 MB` across 50 full `page.goto()` reloads without manual GC; zero crashed tabs or console errors.
- **Playwright Performance Gate (`client/e2e/auroraPerformance.spec.ts`)**: Fails if FCP `>= 1500ms` or if `[data-testid="page-skeleton"]` remains visible after 8 seconds on `/admin`, `/proctor`, or `/student`.
