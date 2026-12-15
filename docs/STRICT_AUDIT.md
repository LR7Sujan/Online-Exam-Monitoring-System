# Strict Proctoring Baseline Audit

## 1. Current Detection Pipeline Architecture

### 1.1 Face Detection (`NO_FACE`, `MULTIPLE_FACES`)
- **Files**: `client/src/hooks/useFaceDetection.ts`, `client/src/utils/faceDetector.ts`, `client/src/workers/detector.worker.ts:111-161`
- **Model & Thread**: `@mediapipe/face_detection` (BlazeFace short-range) runs on the **main thread** (with native `window.FaceDetector` and optical luminance/skin-chroma fallback).
- **Frame Rate**: `300 ms` `setInterval` (`~3.3 fps`, staggered with `isRunning` re-entrancy guard, `useFaceDetection.ts:214-342`).
- **Trigger Rules**:
  - `NO_FACE`: `faceCount === 0` continuously for `>= 5000 ms` (`noFaceStartRef`, `useFaceDetection.ts:251-289`). Captures JPEG via `captureWebcamSnapshotAsync` and invokes `onViolation`.
  - `MULTIPLE_FACES`: `faceCount >= 2` continuously for `>= 5000 ms` (`multiFaceStartRef`, `useFaceDetection.ts:292-325`). Captures JPEG with bounding boxes and invokes `onViolation`.

### 1.2 Phone Detection (`PHONE_DETECTED`)
- **Files**: `client/src/hooks/usePhoneDetection.ts`, `client/src/workers/detector.worker.ts:1-110`
- **Model & Thread**: `@mediapipe/tasks-vision` (`ObjectDetector`, `efficientdet_lite0` float32) runs inside the **Web Worker** (`detector.worker.ts`) on a `320×240` `ImageBitmap`. Currently fetches WASM from `cdn.jsdelivr.net` and `.tflite` from `storage.googleapis.com` at first use.
- **Frame Rate**: `250 ms` `setInterval` (`~4 fps`), skipped when `document.hidden` is true or a check is in flight (`usePhoneDetection.ts:91-120`).
- **Trigger Rule**: `InstantPhoneTracker` fires on a single positive frame with `score >= confidenceThreshold` (default `0.6`); sets 3-check cooldown when paused by the warning gate.

### 1.3 Voice Detection (`VOICE_DETECTED`)
- **Files**: `client/src/hooks/useVoiceDetection.ts`, `client/src/utils/voiceDetector.ts`
- **Engine & Thread**: Web Audio API `MediaStreamAudioSourceNode → AnalyserNode` on the **main thread**, isolating the `300 Hz – 3400 Hz` voice band every `200 ms` (`5 Hz`). Audio is processed strictly in memory and never recorded or uploaded.
- **Trigger Rule**: `5000 ms` noise-floor calibration followed by `VoiceActivityTracker` requiring `>= 4000 ms` of speech inside a `6000 ms` sliding window (`voiceDetector.ts:52-93`).

### 1.4 Shared Detection Manager, Warning Gate, Grace Period & Reporter
- **Shared Media Manager** (`client/src/proctoring/mediaSession.ts`): Singleton owning all `MediaStream`s, tracks, `<video>` elements, `AudioContext`s, `AudioNode`s, intervals, `requestAnimationFrame` loops, and detector disposal (`stopAll()`).
- **Warning Gate & Grace Period** (`client/src/hooks/useProctoring.ts:166-377`, `server/src/routes/sessions.routes.ts:767-856`):
  - Client shows an immediate pending warning overlay (`activeWarningRef`), pauses all detectors (`isDetectionPaused = true`), posts to `POST /api/sessions/:sessionId/violation`, and updates with the authoritative server response.
  - On dismiss (`clearWarning` → `POST /api/sessions/:sessionId/warnings/:warningId/ack`), client and server enforce a `5 s` grace period (`WARNING_GRACE_SECONDS = 5`) during which new violations are paused/ignored (`WARNING_GRACE`).
  - Server also locks `Exam_Sessions FOR UPDATE`, rejects concurrent warnings while `pending_warning_log_id IS NOT NULL` (`WARNING_PENDING`), and applies in-memory `shouldDebounceViolation(sessionId, code)`.
- **Violation Reporter** (`client/src/proctoring/violationReporter.ts`):
  - First event of any code is never debounced; repeats of the same code within `DEBOUNCE_MS = 3000 ms` are suppressed client-side (`shouldSuppressRepeat`).
  - Incident deduplication: `TAB_SWITCH` (`1000 ms` across `blur` + `visibilitychange`), `COPY_PASTE` (`350 ms` across `keydown` + clipboard events).
  - Uses `fetch(..., { keepalive: true })` (with `navigator.sendBeacon` unload fallback), IndexedDB offline retry queue (`proctoriq_violation_queue`), and non-blocking background `PATCH /api/logs/:id/snapshot` upload.

---

## 2. Measured Latency Table (TEST Env, 20 Runs per Browser Trigger)

Measured in headless Chrome against `localhost:5174` / `localhost:4001` (`exam_monitoring_test`) from `performance.now()` at the DOM/input event to pending warning visible and server-confirmed warning visible:

| Trigger | Runs | Pending UI p50 (ms) | Pending UI p95 (ms) | Confirmed UI p50 (ms) | Confirmed UI p95 (ms) | Structural / Window Delay |
|---|---:|---:|---:|---:|---:|---|
| `copy` | 20 | 132.0 | 314.2 | 197.0 | 364.2 | 0 ms (350 ms repeat dedupe) |
| `cut` | 20 | 136.4 | 249.9 | 186.2 | 340.8 | 0 ms (350 ms repeat dedupe) |
| `paste` | 20 | 98.4 | 245.9 | 152.3 | 457.8 | 0 ms (350 ms repeat dedupe) |
| `right_click` (`contextmenu`) | 20 | 129.6 | 248.5 | 180.5 | 291.2 | 0 ms (350 ms repeat dedupe) |
| `devtools_F12` (`keydown`) | 20 | 108.5 | 369.9 | 167.8 | 412.6 | 0 ms (`2000 ms` poll for dimension delta) |
| `alt_tab_blur` (`window.blur`) | 20 | 182.5 | 470.6 | 233.7 | 531.2 | Suppressed `1500 ms` after `requestFullscreen()` |
| `tab_switch_visibility` | 20 | 221.7 | 532.0 | 272.3 | 565.7 | 0 ms (`1000 ms` blur+vis dedupe) |
| `fullscreen_exit` | 20 | 185.3 | 335.0 | 236.9 | 391.5 | Armed only `2000 ms` after entering fullscreen |
| `no_face` | — | — | — | — | — | `5000 ms` continuous 0-face timer + `300 ms` poll (not 20x-sampled; fake stream has no real face) |
| `multiple_faces` | — | — | — | — | — | `5000 ms` continuous ≥2-face timer + `300 ms` poll (fake stream has no real faces) |
| `phone` | — | — | — | — | — | `250 ms` worker poll + first-run CDN model load |
| `voice` | — | — | — | — | — | `5000 ms` calibration + `4000 ms` in `6000 ms` speech window (`200 ms` sample) |

### Ranked Delay Sources
1. **5,000 ms continuous observation timers (`NO_FACE`, `MULTIPLE_FACES`)** (`useFaceDetection.ts:268, 305`): Hard 5 s floor before `onViolation` is even called.
2. **5,000 ms calibration + 4,000 ms-in-6,000 ms speech window (`VOICE_DETECTED`)** (`voiceDetector.ts:52-93`): Requires 4 s of sustained speech before reporting.
3. **5,000 ms post-acknowledge grace period (`WARNING_GRACE_SECONDS = 5`)** (`useProctoring.ts:354-376`, `sessions.routes.ts:836-856`): Pauses all detectors on client and ignores reports on server for 5 s after every dismissed warning.
4. **2,000 ms fullscreen arming window & 1,500 ms blur suppression** (`useProctoring.ts:118, 381`): Exits within 2 s of entering fullscreen and `blur` within 1.5 s of `requestFullscreen()` are dropped.
5. **2,000 ms DevTools dimension-delta polling interval** (`useProctoring.ts:549`): Docked DevTools opened via menu (without shortcut) waits up to 2 s.
6. **3,000 ms repeat debounce (`DEBOUNCE_MS`)** (`violationReporter.ts:10, 183`): Suppresses repeat reports of the same code within 3 s after a send.
7. **Main-thread BlazeFace inference & canvas overlay drawing** (`useFaceDetection.ts:230-245`): Runs every 300 ms on the UI thread alongside React state updates (`setNowTick`, `setFaceCount`, `setStatusText`).
8. **Hidden-tab throttling & explicit `document.hidden` pause** (`usePhoneDetection.ts:93`): Chrome throttles background `setInterval`s to `>= 1000 ms`, and phone detection skips when hidden.
9. **First-run CDN model download (`efficientdet_lite0` + WASM)** (`detector.worker.ts:27-34`): Network fetch latency before the first phone inference can run.
10. **Snapshot capture (`captureWebcamSnapshotAsync`)**: Runs concurrently with `setActiveWarning(pendingState)` and uploads in the background via `PATCH /api/logs/:id/snapshot` so it does **not** block the violation POST (`useProctoring.ts:275-294`).

---

## 3. Face Landmark & Blendshape Availability (Head Pose & Lip Movement)
- **Installed Package**: `@mediapipe/tasks-vision` `^1.2.3` (License: **Apache-2.0**, `client/node_modules/@mediapipe/tasks-vision/package.json:22`) is already installed and exports `FaceLandmarker`.
- **Capabilities**: `FaceLandmarker` provides 478 3D face landmarks, 52 ARKit-compatible `faceBlendshapes` (including `jawOpen`, `mouthClose`, `mouthFunnel`, `mouthPucker`), and 4×4 `facialTransformationMatrixes` (direct yaw/pitch/roll head pose).
- **Local Model Status**: **Not installed locally yet.** `client/public/` currently contains only `favicon.svg`. No model or WASM files are bundled locally.
- **Options & Licenses (awaiting your approval before downloading)**:
  1. **MediaPipe `FaceLandmarker` (`face_landmarker.task` float16, ~3.7 MB) + `@mediapipe/tasks-vision` WASM** — **Apache-2.0**. Runs inside `detector.worker.ts`; typical cost ~12–25 ms/frame on CPU WASM (`~4–6 fps` easily fits worker budget without touching the main thread) and gives both facial transformation matrix (head pose) and mouth blendshapes (`jawOpen`, etc.) in one pass.
  2. **Legacy `@mediapipe/face_mesh`** — **Apache-2.0**, deprecated, no blendshapes or transformation matrix (requires manual PnP solve for head pose), not recommended.

---

## 4. Question Count, Termination, Proctor Notification & Reinstatement
- **Question Count at Session Start**: `POST /api/sessions/start` (`server/src/routes/sessions.routes.ts:270`) returns only the `Exam_Sessions` row (`session`, no `question_count`). Question count is currently fetched separately via `GET /api/sessions/:sessionId` (`sessions.routes.ts:289-296`, `questions.length`) or `GET /api/sessions/:sessionId/questions`.
- **Termination Path** (`server/src/routes/sessions.routes.ts:881-956`):
  - On violation insert, `newTrustScore = Math.max(0, lockedSession.trust_score - vType.penalty_points)`.
  - Currently triggers `TERMINATED_CHEATING` **only** when `newTrustScore < minTrustScore` (no per-exam warning budget yet).
  - Commits the log, calls `CALL sp_SubmitAndGradeExam(sessionId, 'AUTO_TERMINATED')` (which sets `integrity_status = 'DISQUALIFIED'` and grades/zeros the session), and returns `201` with `status: 'TERMINATED_CHEATING'`.
- **Proctor Notification**: `setImmediate` emits `emitViolationNew` and `emitSessionTerminated` (`sessions.routes.ts:937-955`) over Socket/Pusher to live monitor and dashboards.
- **Reinstatement**: **Exists** at `POST /api/proctor/sessions/:sessionId/reinstate` (`server/src/routes/proctor.routes.ts:174-183`), allowing a proctor/admin to un-terminate a `TERMINATED_CHEATING` session with a reason.
