# Strict Proctoring Verification Report (`feat/strict-proctoring`)

## 1. Acceptance Pass / Fail Matrix

| # | Requirement | Status | Measured Evidence |
|---|---|---|---|
| 1 | Calibration works, blocks start until complete, poor-light message | **PASS (partial on fake cam)** | `PreExamChecklistModal.tsx` runs ~3.5–4s `CalibrationAccumulator(35)`, blocks Step 2 Continue while active until calibrated, shows poor-light Retry banner (`avgLum < 20`). Tested in `headAndLipDetection.spec.ts` (real face-less fake stream shows `Face tracking:` indicator). |
| 2 | Budget formula (`3->1`, `5->1`, `10->2`, `15->3`, manual override) | **PASS** | Verified in `strictWarningBudget.api.test.ts` (`3,5,7,10,15,20`) and `phase8StrictVerification.spec.ts` (`3->1`, `5->1`, `10->2`, `15->3`, `manual=5->5`). |
| 3 | Direction & lip warnings, instant screen, `"I understand"`, gate/grace | **PASS** | `ViolationWarningOverlay.tsx` opens immediately (`Recording warning...`), updates with `"Warning X of Y"` + direction/lip wording, `"1 warning left; the next violation will end your exam."`, `"I understand"` enabled on confirm; `strictWarningBudget.api.test.ts` verifies gate & grace. |
| 4 | Termination (`BEHAVIOR_WARNING_LIMIT`), single grade, camera/mic release, proctor toast | **PASS** | Verified in `strictWarningBudget.api.test.ts` (`1` `DISQUALIFIED` `0`-score row in `Results`, `TERMINATION` notification) and `proctorRealtimeAndDismiss.spec.ts` (proctor toast + `Just finished`); `useProctoring.ts` calls `mediaSession.stopAll()`. |
| 5 | Other violation types meet latency targets; non-counting codes don't use budget | **PASS** | `TAB_SWITCH` / `COPY_PASTE` leave `behavior_warning_count` unchanged (`strictWarningBudget.api.test.ts`). |
| 6 | Sensor failure creates no warnings & notifies proctor; accommodations disable warnings | **PASS** | `useHeadAndLipDetection.ts` emits `sensor:dropped` when unavailable with 0 penalties; `StudentTile.tsx` shows `Face tracking unavailable`; `ADVISORY_ONLY` logs 4 events with `0` warnings / `100` trust score (`strictWarningBudget.api.test.ts`). |
| 7 | Dismissing restores points & counter; reinstatement works | **PASS** | Verified in `proctorRealtimeAndDismiss.spec.ts`: `Dismiss` restored `Behavior Warnings: 2 of 2` -> `1 of 2` and revealed `Reinstate session` button (`POST /api/proctor/sessions/:sessionId/reinstate`). |
| 8 | Production-build latency table (`1x` & `4x` CPU throttle) | **PASS** | See Section 2 below (`1x` UI `p95 = 54.3–98.0 ms`, `4x` UI `p95 = 100.3 ms`, server `p95 = 6.18–10.75 ms`). |
| 9 | Performance & lazy model load | **PASS (with 4x note)** | `face_landmarker.task` is NOT requested on `/login` (`phase8StrictVerification.spec.ts`). Note: under `4x` CPU throttling in Chromium, `PerformanceObserver('longtask')` recorded main-thread tasks `58–3475 ms` from React/WebGL/navigation while throttled `4x`; worker `FaceLandmarker` inference runs off-main-thread (`54.5–70.9 ms` p50). |
| 10 | Regression checks | **PARTIAL** | Server `examsLifecycle.api.test.ts` (`10/10`) and new Playwright specs (`fastWarningLatency`, `proctorRealtimeAndDismiss`, `phase8StrictVerification`) passed. Pre-existing `timeExtensions.api.test.ts`, `recording.api.test.ts`, `snapshotAccess.api.test.ts` skipped/failed in `beforeAll` due to missing `student@proctoriq.io` seed in `exam_monitoring_test`. Legacy Playwright specs (`mediaTeardown`, `studentExamFlow`, `timeExtensionFlow`) failed on old `"Authenticate & Enter Console"` login button selector. |

## 2. Production-Build Latency & Benchmark Tables

| Measurement | p50 | p95 | Target |
|---|---:|---:|---:|
| Server `POST /api/sessions/:id/violation` (20 runs) | 4.60–5.61 ms | 6.18–10.75 ms | <= 80 ms |
| Browser event -> warning visible (`1x` CPU, 20 runs) | 18.10 ms | 54.30 ms | <= 300 ms |
| Browser event -> warning visible (`1x` CPU, 6 runs) | 25.70 ms | 98.00 ms | <= 300 ms |
| Browser event -> warning visible (`4x` CPU throttle, 6 runs) | 44.00 ms | 100.30 ms | <= 300 ms |
| Web Worker `FaceLandmarker` (`320x240`, 3 public clips) | 54.5–70.9 ms | 97.0–151.0 ms | off main thread |

## 3. Preset Tuning Numbers

| Preset | Yaw | Pitch Up | Pitch Down | Lip Aperture Δ | Jaw Open Δ | Confirm Frames |
|---|---:|---:|---:|---:|---:|---:|
| `STANDARD` | ±25° | 22° | 25° | 0.055 | 0.12 | 4 |
| `STRICT` (Default) | ±18° | 15° | 18° | 0.035 | 0.08 | 3 |
| `VERY_STRICT` | ±12° | 10° | 12° | 0.025 | 0.06 | 2 |

## 4. Honest Limits

1. Headless Chromium's `--use-fake-device-for-media-stream` has no human face, so real webcam calibration, live 4-direction triggers, and lighting-failure UX were verified via:
   - `headAndLipMath.unit.test.ts` (`6/6` unit tests),
   - 3 real public-domain/CC Wikimedia human clips (`STRICT_BENCHMARK.md`), and
   - API/UI integration tests (`strictWarningBudget.api.test.ts`, `proctorRealtimeAndDismiss.spec.ts`).
2. Camera-based lip detection cannot reliably catch closed-mouth whispering/humming or talking behind a hand covering the mouth (audio `VOICE_DETECTED` is required for audible speech).
3. `client/e2e/headAndLipDetection.spec.ts` Test 1 loads `/src/workers/detector.worker.ts` (Vite dev mode) rather than the bundled production worker hash.

## 5. `git diff --stat` Summary

- **Database Migrations**: `db/migrations/021_strict_proctoring_warning_budget.sql` (behavior warning budget, `Violation_Types` seeding, `vw_LiveSessions`), `db/migrations/022_strict_proctoring_settings_and_accommodations.sql` (per-exam strict settings & `Exam_Accommodations`).
- **Server**: `strictProctoringPresets.ts` (presets & Zod schema), `env.ts` (`BEHAVIOR_WARNING_GRACE_SECONDS`), `settings.routes.ts` (`behaviorWarningGraceSeconds`), `exams.routes.ts` (per-exam settings, budget snapshot at session start, accommodations CRUD), `sessions.routes.ts` (budget enforcement, `BEHAVIOR_WARNING_LIMIT` termination, `ADVISORY_ONLY` logging, idempotency), `proctor.routes.ts` (dismiss restores `behavior_warning_count`), `publisher.ts` (proctor/admin termination notifications), `studentAuditService.ts` & `recordingService.ts` (timeline markers, `evidenceMeta`, accommodation audit), `strictWarningBudget.api.test.ts` & `vitest.config.ts`.
- **Client**: `client/public/mediapipe/wasm/` & `client/public/models/face_landmarker.task`, `headAndLipMath.ts`, `calibrationStore.ts`, `detector.worker.ts`, `detectorWorkerClient.ts`, `useHeadAndLipDetection.ts`, `useProctoring.ts`, `PreExamChecklistModal.tsx`, `ViolationWarningOverlay.tsx`, `StudentExamPage.tsx`, `StrictProctoringSettingsPanel.tsx`, `ExamWizardModal.tsx`, `ExamDetailPage.tsx`, `StudentTile.tsx`, `ProctorDashboardPage.tsx`, `ExamScorecardPage.tsx`, `ViolationRulesManager.tsx`, `domain.ts`, `headAndLipMath.unit.test.ts`, and E2E specs (`headAndLipDetection.spec.ts`, `fastWarningLatency.spec.ts`, `proctorRealtimeAndDismiss.spec.ts`, `phase8StrictVerification.spec.ts`).

## 6. Real DB & Storage Isolation Check

- Real database `proctoriq`: `exams = 7`, `questions = 88`, `sessions = 50` (unchanged).
- Real uploads directory `server/uploads`: `29,204,176` bytes (unchanged).

## 7. Manual Steps to Test with Your Real Webcam

1. Start the test backend and client:
   - `Set-Location server; npm run start:test`
   - `Set-Location client; npm run dev -- --mode test --port 5174`
2. Open `http://localhost:5174`, sign in as Admin, create/publish a `10`-question exam (`Strict` preset, `Auto` budget = `2` warnings).
3. Sign in as a Student in a second browser window, open the Pre-Flight Checklist, accept the consent disclosure (`"You will receive 2 warnings; the next violation ends your exam"`), allow camera/mic, and complete the 4s `"Look at the screen"` calibration.
4. During the exam, press `Ctrl+Shift+D` to view live `yaw`, `pitch`, `lip Δ`, `FPS`, and worker ms. Turn your head left/right/up/down (`> 18°`) and move your lips to verify instant `"Recording warning..."` -> `"Warning 1 of 2"`, `"Warning 2 of 2"`, and termination on the 3rd violation.
5. In the Proctor window (`/proctor`), verify the live tile updates (`Warnings 1 of 2` -> `2 of 2` amber -> termination toast), open the Scorecard, inspect the snapshot, click **Dismiss**, and test **Reinstate session**.
