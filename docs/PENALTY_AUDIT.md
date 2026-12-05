# ProctorIQ Penalty Pipeline Audit

**Date:** 2026-12-05  
**Environment:** Test (`exam_monitoring_test`, API `:4001`, Vite preview `:5174`, PollingRealtimeAdapter `2500ms`)  
**Scope:** End-to-end latency, reliability (20 attempts per trigger), listener coverage, transport behavior, and ranked bottlenecks. Report only — no source code modified.

---

## 1. End-to-End Latency Table (20 Attempts per Trigger)

Measured from `t0` (event/action dispatched in student browser) to:
- **Request Sent (`reqMs`)**: `POST /api/sessions/:id/violation` initiated
- **Server Response (`resMs`)**: HTTP `201` response received by student client
- **Warning Visible (`warnMs`)**: `[role="alertdialog"]` (`ViolationWarningOverlay`) visible to student
- **Proctor Tile Updated (`proctorMs`)**: Proctor dashboard receives event / refreshes `live-monitor`

| Trigger | Code | reqMs (p50 / p95) | resMs (p50 / p95) | warnMs (p50 / p95) | proctorMs (p50 / p95) |
|---|---|---:|---:|---:|---:|
| Tab switch: `Ctrl+Tab` | `TAB_SWITCH` | 753 / 753 ms *(n=1)* | 843 / 843 ms | 852 / 852 ms | 2518 / 2518 ms |
| Tab switch: Another tab | `TAB_SWITCH` | — / — | — / — | — / — | — / — |
| Tab switch: `Alt+Tab` (window `blur`) | `TAB_SWITCH` | 7 / 461 ms | 38 / 758 ms | 65 / 810 ms | 1429 / 2099 ms |
| Tab switch: Minimize (`visibilitychange`) | `TAB_SWITCH` | 503 / 746 ms | 582 / 802 ms | 609 / 948 ms | 1386 / 2261 ms |
| Copy: `Ctrl+C` with selection | `COPY_PASTE` | 33 / 191 ms | 57 / 361 ms | 64 / 399 ms | 864 / 2262 ms |
| Copy: `Ctrl+C` no selection | `COPY_PASTE` | 50 / 289 ms | 241 / 576 ms | 261 / 589 ms | 1041 / 2423 ms |
| Right click (`contextmenu`) | `COPY_PASTE` | 299 / 508 ms | 332 / 709 ms | 353 / 783 ms | 1034 / 2402 ms |
| Cut (`Ctrl+X`) | `COPY_PASTE` | 57 / 246 ms | 184 / 504 ms | 205 / 519 ms | 693 / 2223 ms |
| Paste (`Ctrl+V`) | `COPY_PASTE` | 34 / 151 ms | 175 / 313 ms | 175 / 373 ms | 1389 / 2255 ms |
| Fullscreen exit (`fullscreenchange`) | `FULLSCREEN_EXIT` | 308 / 754 ms | 332 / 908 ms | 366 / 914 ms | 1361 / 1888 ms |
| DevTools open (`F12`) | `DEVTOOLS_OPEN` | 33 / 201 ms | 168 / 343 ms | 228 / 474 ms | 1371 / 2120 ms |
| DevTools open (`Ctrl+Shift+I`) | `DEVTOOLS_OPEN` | 50 / 105 ms | 227 / 319 ms | 246 / 329 ms | 1012 / 2202 ms |
| No face (5s continuous observation) | `NO_FACE` | 3248 / 5096 ms | 3471 / 5377 ms | 3472 / 5389 ms | 3647 / 3752 ms |
| Speech (4s in 6s window) | `VOICE_DETECTED` | — / — | — / — | — / — | — / — |
| Multiple faces (5s observation) | `MULTIPLE_FACES` | *Not triggered* | — | — | — |
| Phone detected (instant frame) | `PHONE_DETECTED` | *Not triggered* | — | — | — |

> **Notes on AI triggers in headless Chromium:**
> - `NO_FACE` fired in 2/20 attempts within the 6.5s per-round measurement window because MediaPipe model initialization + 5s observation exceeded 6.5s on cold/concurrent workers (`listener_never_fired` within window on the remaining 18).
> - `VOICE_DETECTED` (`0/20`) failed to trigger with a continuous steady-state WAV (`speech_test.wav`) because `AudioVoiceDetector` calibrates its ambient noise floor during the first ~2s of `start(stream)`, calibrating above a constant-volume tone.
> - `MULTIPLE_FACES` and `PHONE_DETECTED` require real multi-face / phone video frames and were not triggered on Chromium's synthetic green test stream.

---

## 2. Reliability Table (20 Attempts per Trigger)

| Trigger | Attempts | DB Log Rows | Warning Screen | Trust Deducted | Miss Reasons |
|---|---:|---:|---:|---:|---|
| Tab switch: `Ctrl+Tab` | 20 | 1 | 1 | 1 | `listener_never_fired` (19) — browser/OS shortcut does not fire `blur`/`visibilitychange` on a single-tab page without a `keydown` fallback |
| Tab switch: Another tab | 20 | 0 | 0 | 0 | `listener_never_fired` (20) — `other.bringToFront()` in headless Chromium did not transition `document.hidden` or fire `window.blur` |
| Tab switch: `Alt+Tab` (window `blur`) | 20 | 20 | 20 | 20 | — |
| Tab switch: Minimize | 20 | 20 | 20 | 20 | — |
| Copy: `Ctrl+C` with selection | 20 | 20 | 20 | 20 | — |
| Copy: `Ctrl+C` no selection | 20 | 20 | 20 | 20 | — |
| Right click (`contextmenu`) | 20 | 20 | 20 | 20 | — |
| Cut (`Ctrl+X`) | 20 | 20 | 20 | 20 | — |
| Paste (`Ctrl+V`) | 20 | 20 | 20 | 20 | — |
| Fullscreen exit | 20 | 20 | 20 | 20 | — |
| DevTools open (`F12`) | 20 | 20 | 20 | 20 | — |
| DevTools open (`Ctrl+Shift+I`) | 20 | 20 | 20 | 20 | — |
| No face (5s observation) | 20 | 2 | 2 | 2 | `listener_never_fired` (18) — 6.5s probe window shorter than MediaPipe warm-up + 5s observation under 4x worker load |
| Speech (`VOICE_DETECTED`) | 20 | 0 | 0 | 0 | `listener_never_fired` (20) — adaptive noise floor calibrated to continuous test tone |

---

## 3. Code Path Trace & Delay Sources

### Standard Flow
1. **Listener (`client/src/hooks/useProctoring.ts` or AI hooks)**:
   - Browser listeners (`visibilitychange`, `blur`, `fullscreenchange`, `copy`, `cut`, `paste`, `contextmenu`, `keydown`, 2000ms `devToolsInterval`) call `reportViolation(code, evidenceMeta, snapshot)`.
   - AI hooks:
     - `useFaceDetection.ts` (`300ms` `setInterval`, main-thread `detectFacesInVideo` + canvas bounding boxes, `5000ms` continuous observation for `NO_FACE` / `MULTIPLE_FACES`).
     - `usePhoneDetection.ts` (`250ms` `setInterval`, offloaded to Web Worker `detectorWorkerClient.detectPhone`, instant single-frame trigger).
     - `useVoiceDetection.ts` (`AudioVoiceDetector` Web Audio RMS/speech-band analysis, `4s` speech in `6s` window).
2. **Client Gate & Debounce (`useProctoring.ts:138-156`)**:
   - Guards: `enabled`, `sessionId`, `!isTerminatedRef`, `activeWarningRef === null`, `!isDetectionPausedRef`, `!inFlightViolationRef`.
   - 3-second per-code debounce (`lastTs > 0 && now - lastTs < 3000`) — **does not delay the first event**.
   - **Non-blocking snapshot**: `POST /api/sessions/:id/violation` is sent *immediately* without awaiting snapshot encode/upload; `PATCH /api/logs/:id/snapshot` runs in the background after `res.logId` returns.
3. **Server Handler & DB Transaction (`server/src/routes/sessions.routes.ts:712-860`)**:
   - `violationRateLimiter` -> Zod `validate` -> `getCachedViolationType(code)` -> `shouldDebounceViolation(sessionId, code)` (3s in-memory map).
   - `FOR UPDATE` row lock on `Exam_Sessions` (`id = ?`), checks `status === 'IN_PROGRESS'`, `pending_warning_log_id IS NULL`, and `WARNING_GRACE_SECONDS` (`5s` after `last_warning_ack_at`).
   - `INSERT INTO Proctoring_Logs` -> MySQL trigger deducts `penalty_points` from `Exam_Sessions.trust_score` and auto-terminates if `< min_trust_score`.
   - Inserts `Session_Warnings` row, commits, and publishes `violation:new` + `warning:issued`.
4. **Student UI Update (`useProctoring.ts:189` & `StudentExamPage.tsx:1389`)**:
   - `setActiveWarning(normalizedRes)` renders `ViolationWarningOverlay` portal (`warnMs - resMs` ~1–60ms).
5. **Proctor Tile Update (`PollingAdapter.ts:21` & `ProctorDashboardPage.tsx:263`)**:
   - `PollingRealtimeAdapter` polls `GET /api/events` every `2500ms`.
   - `onViolation` triggers `batchInvalidate()` (`requestAnimationFrame`), which refetches `GET /api/proctor/live-monitor`.

---

## 4. Listener Coverage Audit

| Category | Currently Covered | Missing / Gaps |
|---|---|---|
| **Tab / Focus Switch** | `document` `visibilitychange` (`document.hidden`), `window` `blur` | `pagehide` (navigation/tab close), `Ctrl+Tab` / `Alt+Tab` `keydown` heuristics |
| **Clipboard & Content** | `document` `copy`, `cut`, `paste`, `contextmenu`; `select-none` CSS on root | `keydown` for `Ctrl/Cmd+A`, `Ctrl/Cmd+C/X/V` fallback, `Ctrl/Cmd+Insert` / `Shift+Insert`, `PrintScreen` (`keyup`), `selectstart` / `dragstart` listeners |
| **DevTools Inspection** | `keydown`: `F12`, `Ctrl+Shift+I/J/C`, `Ctrl+U`; `2000ms` window outer/inner delta (`>160px`) | macOS shortcuts (`Cmd+Option+I/J/C/U`), Firefox `Ctrl+Shift+K`, undocked DevTools (delta = 0) |
| **Fullscreen** | `document` `fullscreenchange` (armed after `isExamReady` + `fullscreenElement` + `2000ms` window) | — |

---

## 5. Transport, Hidden Tab, and Offline Behavior

- **HTTP Transport (`client/src/lib/api.ts`)**: Violations use `axiosInstance.post('/sessions/:id/violation')` (standard XHR/fetch, `20000ms` timeout). It does **not** use `fetch(..., { keepalive: true })` or `navigator.sendBeacon`, so violations fired right as a tab closes or navigates away can be aborted by the browser.
- **Hidden Tab Behavior**:
  - `usePhoneDetection.ts:93` explicitly returns early when `document.hidden`.
  - `setInterval` timers (`300ms` face, `250ms` phone, `2000ms` DevTools, `2500ms` event polling) are throttled (`>= 1000ms` or suspended) by browsers when the tab is hidden.
- **Offline Behavior (`useProctoring.ts:226`)**:
  - If `api.post` fails due to network loss, `catch` only logs `console.warn` and resets `inFlightViolationRef`. Unlike answer autosave (`retryQueueRef`), **violations have no offline retry queue** and are permanently dropped if fired offline.

---

## 6. Ranked Causes of Latency & Missed Penalties (With Evidence)

1. **Proctor Realtime Polling Interval (`2500ms`) + Query Refetch (`proctorMs` p50 `693–1429ms`, p95 `1888–2518ms`)**  
   `PollingRealtimeAdapter.defaultPollInterval = 2500` (`PollingAdapter.ts:21`) plus `queryClient.invalidateQueries(['proctor-live-monitor'])` adds `0.7s–2.5s` to every proctor tile update when Pusher/WebSockets are not active.
2. **Missing `pagehide` & Keyboard Fallbacks for Tab/Clipboard/PrintScreen (`0/20` on `Another tab`, `1/20` on `Ctrl+Tab`)**  
   Relying solely on `visibilitychange` + `blur` misses `Ctrl+Tab` when browser shortcuts don't blur the window, and `copy`/`cut`/`paste` miss `Ctrl+A`, `PrintScreen`, and `Insert` clipboard variants.
3. **No Offline Queue or `keepalive`/`sendBeacon` on Violation Transport**  
   `useProctoring.ts:226` drops failed violation requests on offline/network blips, and XHR without `keepalive`/`sendBeacon` risks cancellation on `pagehide`/tab close.
4. **Adaptive Noise-Floor Calibration Blindness to Constant Speech (`0/20` on steady `speech_test.wav`)**  
   `AudioVoiceDetector` calibrates its baseline during the initial ~2s of `start(stream)`; if speech/noise is already present at exam start, the threshold calibrates too high.
5. **Main-Thread Face Detection & `requestAnimationFrame`/Interval Coupling (`useFaceDetection.ts:214`)**  
   Face detection runs on the main thread every `300ms` (with a `5000ms` observation window), competing with UI rendering and delaying `NO_FACE` / `MULTIPLE_FACES` under CPU load (`2/20` within 6.5s under 4x worker concurrency).
