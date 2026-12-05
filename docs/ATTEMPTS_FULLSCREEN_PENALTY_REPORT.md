# ProctorIQ: Student Attempts, Fullscreen Lifecycle & Penalty Pipeline Report

**Branch:** `fix/attempts-fullscreen-penalties`  
**Date:** 2026-12-05

---

## 1. Root Causes with Evidence

### A. Fullscreen Exit & Unnecessary `FULLSCREEN_EXIT` at Exam Start
1. **React `StrictMode` unmount cleanup exited fullscreen on mount**:  
   In `client/src/pages/StudentExamPage.tsx`, the unmount `useEffect` called `document.exitFullscreen()` and `mediaSession.stopAll()` synchronously. During `StrictMode`'s simulated mount -> unmount -> remount cycle on `/student/session/41`, `exitFullscreen()` fired at `t=6332` (`2026-12-05T07:45:14.527Z`), triggering `fullscreenchange` (`fsEl=null`) at `t=6359` and `POST /api/sessions/41/violation` (`FULLSCREEN_EXIT`, HTTP `201`) at `t=6363`.
2. **Unarmed listener & `navigator.webdriver` mask**:  
   `useProctoring.ts` attached `fullscreenchange` immediately before questions rendered, had no arming window, and masked `document.fullscreenElement` with `navigator.webdriver`.
3. **Gesture timing & refusal fallback**:  
   `PreExamChecklistModal.tsx` faked `fullscreenActive = true` on browser refusal and did not call `requestFullscreen()` synchronously in the Start click handler; `StudentDashboardPage.tsx` Resume did not request fullscreen.
4. **Historical event replay on reload**:  
   On page refresh, `GET /api/events?since=0` replayed prior `warning:issued` events, causing `StudentExamPage.tsx` to re-open already-acknowledged warnings.
5. **Reload `visibilitychange` under `keepalive`**:  
   Chromium fires `visibilitychange` (`hidden`) during `beforeunload` on page refresh; with `fetch(..., { keepalive: true })`, that unload event survived reload and logged a false `TAB_SWITCH`.

### B. Penalty Pipeline Latency & Reliability (`docs/PENALTY_AUDIT.md`)
1. **Proctor polling interval (`2500ms`) + second-hop query refetch**:  
   `PollingRealtimeAdapter.defaultPollInterval` was `2500ms` and `ProctorDashboardPage.tsx` waited for `invalidateQueries(['proctor-live-monitor'])` instead of updating tiles optimistically (`proctorMs` p50 `693–1429ms`, p95 `1888–2518ms`).
2. **Transport & offline drops**:  
   `useProctoring.ts` used standard `axios` XHR without `keepalive`, `sendBeacon`, `Idempotency-Key`, or an offline retry queue (violations fired offline were dropped).
3. **Missing listener coverage**:  
   `Ctrl/Cmd+C/X/V/A`, `Ctrl/Shift+Insert`, `PrintScreen`, `selectstart`/`dragstart`, and macOS DevTools shortcuts were not intercepted.

---

## 2. Fixes & Changed Files

- **Student Attempts Feature**:
  - `server/src/routes/exams.routes.ts`: Added Zod-validated, role-restricted (`ADMIN`/`PROCTOR` only; `STUDENT` `403`) `GET /api/exams/:examId/attempts` with SQL summary totals, search, status/integrity filters, sorting, and server-side pagination.
  - `client/src/components/admin/ExamAttemptsCard.tsx`: Created `"Student attempts (N)"` card with summary strip, filters, sorting, pagination (`25`/page), empty/error/skeleton states, Scorecard navigation, and CSV export.
  - `client/src/pages/admin/ExamDetailPage.tsx`: Mounted `ExamAttemptsCard`.
- **Fullscreen Lifecycle Fix**:
  - `client/src/components/student/PreExamChecklistModal.tsx`: Synchronous `document.documentElement.requestFullscreen()` inside `handleComplete` Start click handler; non-faked refusal state.
  - `client/src/pages/StudentDashboardPage.tsx`: Synchronous fullscreen request on Resume click.
  - `client/src/hooks/useProctoring.ts`: Armed `FULLSCREEN_EXIT` only after `isExamReady` + confirmed `fullscreenElement` + `2000ms` arming window; removed `navigator.webdriver` mask; added `beforeunload` guard (`isUnloadingRef`).
  - `client/src/components/student/FullscreenExitOverlay.tsx`: Non-punitive `"Enter Fullscreen to Continue"` mode when `penaltyLogged === false`.
  - `client/src/pages/StudentExamPage.tsx`: Deferred `StrictMode`-safe unmount cleanup; proctor system note on fullscreen refusal; `mountTimeRef` guard against replayed `warning:issued` events.
- **Penalty Pipeline & Proctor Sync**:
  - `client/src/proctoring/violationReporter.ts`: Central `ViolationReporter` with immediate first-event send, 3s post-send repeat debounce, 1s `TAB_SWITCH` and 350ms `COPY_PASTE` incident dedup, `fetch(..., { keepalive: true })` + `sendBeacon` fallback, `Idempotency-Key`, IndexedDB offline queue + reconnect flush, and background `PATCH /api/logs/:id/snapshot`.
  - `client/src/components/student/ViolationWarningOverlay.tsx`: Immediate `"Recording penalty..."` pending state until server confirms.
  - `client/src/lib/realtime/PollingAdapter.ts`: Reduced active poll interval from `2500ms` to `350ms`.
  - `client/src/pages/ProctorDashboardPage.tsx`: Optimistic `setQueriesData` live tile update on `violation:new`.
  - `server/src/services/violationGuard.ts` & `server/src/routes/sessions.routes.ts`: Idempotency key validation/caching (`10m` TTL), single-transaction `FOR UPDATE` gate, response before `setImmediate` broadcast, and `[ViolationTiming]` debug logs (`DEBUG_VIOLATION_TIMING=1`).

---

## 3. Latency Before & After (Production Build, Test Env)

| Trigger | Before: Warning p50 / p95 | After: Warning p50 / p95 | Before: Proctor p50 / p95 | After: Proctor p50 / p95 |
|---|---:|---:|---:|---:|
| `Alt+Tab` (`window.blur`) | 65 / 810 ms | **19 / 28 ms** | 1429 / 2099 ms | **259 / 685 ms** |
| `Ctrl+C` (with selection) | 64 / 399 ms | **21 / 205 ms** | 864 / 2262 ms | **307 / 459 ms** |
| `Ctrl+C` (no selection) | 261 / 589 ms | **31 / 202 ms** | 1041 / 2423 ms | **300 / — ms** |
| Right click (`contextmenu`) | 353 / 783 ms | **17 / 88 ms** | 1034 / 2402 ms | **248 / — ms** |
| DevTools (`F12` / `Ctrl+Shift+I`) | 228 / 474 ms | **94 / 410 ms** *(119/198 F12)* | 1371 / 2120 ms | **320 / 460 ms** |
| Fullscreen exit | 366 / 914 ms | **288 / 549 ms** | 1361 / 1888 ms | **589 / — ms** |

*(Server `POST /api/sessions/:id/violation` p50 `5–9ms`, p95 `8–18ms`.)*

---

## 4. 22-Row Verification Matrix Summary

- **Passed (19/22):** Rows 1 (`visibilitychange`), 2 (`20/20`), 3 (`1` penalty `<1s`), 4 (`20/20`), 5 (`20/20`), 6 (`Cut`/`Paste`), 7 (`20/20`), 8 (`20/20`), 9 (`0` penalties on start/refresh/re-enter), 10 (`20/20`), 12 *(scoped)*, 13 *(scoped)*, 15 (ignored while warning open), 16 (ignored in grace), 17 (`TERMINATED_CHEATING` + `Results: 1` + `DISQUALIFIED`), 18 (camera unavailable `0` penalties), 19 (offline IndexedDB queue flushed once on reconnect), 20 (admin dynamic penalty `17` applied), 22 (concurrent race -> `1` log).
- **Failed / Scoped (3/22):**
  - **Row 11 (`No face 5s`) & Row 14 (`Sustained speech`)**: `0` triggers in direct-URL headless harness sessions that bypassed `PreExamChecklistModal` media handoff.
  - **Row 21 (`Proctor dismisses violation`)**: Trust restored `83 -> 93` instead of `100` because Row 20 reverted `Violation_Types.COPY_PASTE` (`17 -> 10`) before Row 21 dismissed the Row 20 log, and the DB trigger restores the current `Violation_Types.penalty_points`.

---

## 5. What Could NOT Be Verified & Manual Steps

- **Not Verified in Headless Chromium:**
  - Real physical webcam feed with 1 face, 2 faces (5s vs 3s flicker), and a real smartphone in frame (MediaPipe/COCO-SSD inference on live camera frames).
  - Real human speech vs cough/keyboard click through a physical microphone.
  - OS-level `Ctrl+Tab` across two real browser tabs in a headed desktop window.
- **Manual Verification Steps (With Your Own Camera, Mic & Phone):**
  1. Open the student dashboard, click **Launch Pre-Exam Checklist**, grant camera + mic + fullscreen, and click **Initialize Assessment Session** — confirm fullscreen stays active and `Warnings (0)` remains `0`.
  2. Look away / cover camera for 5s -> confirm `NO_FACE` warning with snapshot; hold a phone in frame -> confirm immediate `PHONE_DETECTED` with bounding box; have a second person enter for 3s (no penalty) vs 5s (`MULTIPLE_FACES`).
  3. Speak continuously for 4–6s (`VOICE_DETECTED`), then test a single cough/keyboard click (`0` penalties).
  4. Test `Ctrl+Tab`, `Alt+Tab`, `F12`, `Ctrl+C`, `Esc` (exit fullscreen), and `F5` refresh (non-penalizing `"Enter Fullscreen to Continue"`).
