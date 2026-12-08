# Recording Delete UI & Lifecycle Fix Report

**Branch**: `fix/recording-delete-ui`  
**Date**: 2026-12-08

## 1. Root Cause Diagnosis
When deleting a webcam exam recording from the scorecard's `RecordingPlayer`:
1. **Incomplete query invalidation**: `deleteRecordingMutation.onSuccess` in `client/src/components/recording/RecordingPlayer.tsx` only invalidated `['recording-review', recordingId]` and `['session-recording']`. It never updated or invalidated `['session-scorecard', sessId]`, `['student-sessions', studentId]`, `['student-profile', studentId]`, `['admin-exam-detail', examId]`, `['admin-exams-overview']`, or `['admin-recording-storage']`.
2. **Stale parent prop**: `ExamScorecardPage.tsx` renders `<RecordingPlayer recordingId={recording.recordingId} mode="embedded" />` from `['session-scorecard', sessId]`; because that query stayed stale, `recording.hasRecording` remained `true` and `<RecordingPlayer />` stayed mounted.
3. **Active `<video>` buffer not cleared**: `RecordingPlayer` never called `video.pause()`, `video.removeAttribute('src')`, `video.load()`, or cleared `signedStreamUrl`/`streamExpiresAt` on delete or unmount, allowing buffered video to keep playing in memory.
4. **Server & realtime gaps**: `DELETE /api/recordings/:recordingId` lacked idempotency (second delete returned `404`), lacked `legal_hold` / `TERMINATED_CHEATING` / `CONFIRMED` violation guards (`409`), and did not emit a `recording:deleted` realtime event to open admin/proctor tabs.

## 2. Changes Made
### Server
- [`server/src/realtime/publisher.ts`](file:///d:/Online-Exam-Monitoring-System-main/server/src/realtime/publisher.ts): Added `emitRecordingDeleted` publishing `recording:deleted` to `CHANNELS.PROCTORS` and `CHANNELS.session(sessionId)`.
- [`server/src/services/recordingService.ts`](file:///d:/Online-Exam-Monitoring-System-main/server/src/services/recordingService.ts): Updated `deleteRecording` to return `DeleteRecordingResult` (`{ deleted, alreadyDeleted, recordingId, sessionId, examId, studentId, deletedAt, deletedByName }`), block with `409` if `legal_hold` is active, session status is `TERMINATED_CHEATING`, or `CONFIRMED` violations exist (unless `bypassGuards` is set for retention pruning), and return `{ deleted: true, alreadyDeleted: true }` idempotently when already removed.
- [`server/src/routes/recordings.routes.ts`](file:///d:/Online-Exam-Monitoring-System-main/server/src/routes/recordings.routes.ts): Updated `DELETE /api/recordings/:recordingId` to pass `deletedByName` (`Users.full_name`) and emit `recording:deleted` via `emitRecordingDeleted`.
- [`server/tests/recording.api.test.ts`](file:///d:/Online-Exam-Monitoring-System-main/server/tests/recording.api.test.ts): Added assertions for idempotent double delete (`200 alreadyDeleted: true`), `409 LEGAL_HOLD_ACTIVE` guard, and immediate `404` on old signed stream URL after delete.

### Client
- [`client/src/utils/recordingCache.ts`](file:///d:/Online-Exam-Monitoring-System-main/client/src/utils/recordingCache.ts): Added `invalidateRecordingQueries` to remove `['recording-review', recordingId]`, update `['session-scorecard', sessionId]` in-place (`hasRecording: false`, `recordingId: null`, `status: 'DELETED'`, deleted message), and invalidate `['session-scorecard']`, `['session-recording']`, `['student-sessions']`, `['student-profile']`, `['admin-exam-detail']`, `['admin-exams-overview']`, `['admin-recording-storage']`, and `['notifications']`.
- [`client/src/components/recording/RecordingPlayer.tsx`](file:///d:/Online-Exam-Monitoring-System-main/client/src/components/recording/RecordingPlayer.tsx): Added `stopAndClearVideo()` (`pause()`, `removeAttribute('src')`, `load()`, exits PiP/fullscreen, revokes blob URL, clears `signedStreamUrl` and `streamExpiresAt`), unmount/close cleanup, `recording:deleted` socket listener, `404`/`410` stream handling, disabled/spinner pending state, and inline error + `Retry` button inside the delete modal.
- [`client/src/context/SocketContext.tsx`](file:///d:/Online-Exam-Monitoring-System-main/client/src/context/SocketContext.tsx): Added global `recording:deleted` listener calling `invalidateRecordingQueries`.
- [`client/src/pages/ExamScorecardPage.tsx`](file:///d:/Online-Exam-Monitoring-System-main/client/src/pages/ExamScorecardPage.tsx): Added `onDeleted` callback moving focus to the empty/deleted recording card (`data-testid="scorecard-recording-empty"`).
- [`client/e2e/recordingDeleteFlow.spec.ts`](file:///d:/Online-Exam-Monitoring-System-main/client/e2e/recordingDeleteFlow.spec.ts): Added E2E Playwright suite covering delete mid-playback at 2x, 404 on old signed URL, idempotent double delete, forced 500 error + Retry, multi-tab `recording:deleted` realtime stop, unmount cleanup, and dark/light screenshots.

## 3. Verification Results (After Final Edit)
- `npm run typecheck` (server + client `tsc --noEmit`): **0 errors** (exit code 0).
- `npm run lint` (`server` + `client` + `check_brand_tokens.mjs`): **0 errors** (1 pre-existing warning in `Skeleton.tsx`; 0 warnings in touched files).
- `npm run build` (server `tsc -p tsconfig.json` + client `tsc -b && vite build`): **passed** (exit code 0).
- `npm --prefix server run test:vitest -- tests/recording.api.test.ts`: **12 passed, 0 failed** (565ms).
- `npx playwright test e2e/recordingDeleteFlow.spec.ts` (TEST env `:4001` / `:5174` / `exam_monitoring_test`): **4 passed, 0 failed** (22.4s).
- Pre-existing Playwright regression specs (`evidenceSnapshot.spec.ts`, `mediaTeardown.spec.ts`, `scorecardRecordingPlayer.spec.ts`): **0 passed, 8 failed** — all 8 timed out waiting on the pre-existing login selector `button:has-text("Authenticate & Enter Console")` (the login button selector was changed in prior UI work).

## 4. Real Database & Storage Isolation Check
- Real database `proctoriq` (read-only): `Exam_Sessions = 46`, `Proctoring_Logs = 312`, `Exam_Recordings = 1`.
- `server/uploads`: `140` files, `16,452,428` bytes.
- `server/uploads-test`: `1` file (cleaned by Playwright teardown).
