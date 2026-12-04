# Aurora OS Phase 1 Baseline (`design/aurora-os`)

- **Branch**: `design/aurora-os` (branched cleanly from `main`, working tree clean prior to docs)
- **Date**: 2026-12-04

---

## 1. Static Checks & Production Build

| Check | Command | Result | Notes |
| --- | --- | --- | --- |
| TypeScript | `npm --prefix client run typecheck` (`tsc --noEmit`) | **PASS** (exit `0`) | Zero type errors |
| Lint | `npm --prefix client run lint` | **PASS** (exit `0`) | 0 errors, 1 pre-existing warning (`Skeleton.tsx:15` react-refresh) |
| Production Build | `npm --prefix client run build` | **PASS** (exit `0`) | Built in `12.87s` (`2657` modules) |
| Server Tests | `npm --prefix server test` | **FAIL / TIMED OUT** | `api.unit.test.ts:107` failed (`401 !== 403`) and process hung after subtest |

---

## 2. Production Bundle Size (`client/dist`)

- **Total `client/dist` size**: `2,311,106` bytes (`2.2 MB`)
- **Largest chunks**:
  - `dist/assets/vendor-charts-DjVKsCPT.js` — `444.98 kB` (`118.09 kB` gzip)
  - `dist/assets/index-BT0IU00c.js` — `215.98 kB` (`60.81 kB` gzip)
  - `dist/assets/vendor-utils-BQS-MPOi.js` — `193.61 kB` (`62.83 kB` gzip)
  - `dist/assets/vendor-react-zqOO9iks.js` — `173.69 kB` (`57.42 kB` gzip)
  - `dist/assets/vision_bundle-AQH7B-Dv.js` — `154.57 kB` (`46.06 kB` gzip)
  - `dist/assets/detector.worker-2mq5hI_N.js` — `145.65 kB`
  - `dist/assets/AdminDashboardPage-DY578_8p.js` — `129.65 kB` (`29.77 kB` gzip)
  - `dist/assets/vendor-motion-BsUIO50Q.js` — `116.17 kB` (`38.52 kB` gzip)
  - `dist/assets/index-SjMTGzcl.css` — `104.65 kB` (`17.13 kB` gzip)

---

## 3. Runtime Timings (Test Environment: `http://localhost:5174` -> `http://localhost:4001`)

Measured in headless Chromium (`1440x900`) using `PerformanceObserver` (`longtask`) and `performance.getEntriesByName('first-contentful-paint')`:

| Route | FCP | DOMContentLoaded | Long Tasks (>50ms) | Max Long Task |
| --- | --- | --- | --- | --- |
| Login (`/`) | `9580ms` *(cold Vite dev compile)* | `8433ms` | `4` | `228ms` |
| Admin Overview (`/admin`) | `216ms` | `101ms` | `3` | `82ms` |
| Live Monitor (`/proctor`) | `240ms` | `136ms` | `3` | `99ms` |
| Student Dashboard (`/student`) | `388ms` | `177ms` | `1` | `64ms` |

- **Student `requestAnimationFrame` average frame time**: `22.41ms`
- **Active exam room (`/student/session/:id`) detection loop frame time**: Not directly measured in this headless baseline (requires starting an active camera/exam session).
