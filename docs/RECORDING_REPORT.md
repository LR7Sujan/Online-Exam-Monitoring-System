# Recording Streaming & Capture Fix Report (`fix/recording-stream`)

## 1. Root Cause Summary

1. **Chunk-Deletion Bug in Client Finalization (Primary Cause for Session 57)**:
   - `client/src/utils/recordingQueue.ts` deleted each uploaded chunk (`0..N-1`) from IndexedDB immediately after `PUT /api/sessions/:id/recording/chunks/:index` succeeded.
   - At exam end, `client/src/hooks/useExamRecorder.ts` (`flushAndFinish`) called `getAllSessionChunkBlobs()`, which only retrieved the un-uploaded final tail chunk (e.g. `211,763` bytes for session 57, starting at raw Matroska bytes `43cb810a5f...` with **no EBML header, Segment, Info, Tracks, or Cues**), uploaded it to `POST /recording/upload`, and deleted the earlier chunks from server storage. Chromium rejected the resulting file with `MEDIA_ERR_SRC_NOT_SUPPORTED` (`error.code = 4`).
2. **Raw Chunk Body-Parser Failure**:
   - `express.raw({ type: ['video/webm', 'application/octet-stream', '*/*'] })` could leave `req.body` as `{}` (`Object`) for certain chunk requests, throwing HTTP `500`.
3. **Player Error Masking & Token Handling**:
   - `RecordingPlayer.tsx` mapped all errors to `"Unable to stream recording..."` with `"Retry Stream"`, embedded the full user JWT in `?token=...`, and did not refresh expired stream URLs.
   - `recordings.routes.ts` lacked `HEAD`, `Cache-Control: private, max-age=300, no-transform`, compression exclusion, and access-log debouncing.

---

## 2. Fixes Implemented

- **Client Chunk Retention, Retry & Ordering**:
  - [recordingQueue.ts](file:///d:/Online-Exam-Monitoring-System-main/client/src/utils/recordingQueue.ts): Marks uploaded chunks `status: 'UPLOADED'` in IndexedDB instead of deleting them prematurely; `clearSessionChunks()` removes them only after finalization succeeds.
  - [useExamRecorder.ts](file:///d:/Online-Exam-Monitoring-System-main/client/src/hooks/useExamRecorder.ts): Adds `online` reconnect flush for queued chunks, waits for final `ondataavailable`, and verifies the assembled blob begins with the WebM EBML header (`1A 45 DF A3`) before `POST /recording/upload` (falling back to server chunk assembly `/recording/finish` otherwise).
  - [StudentExamPage.tsx](file:///d:/Online-Exam-Monitoring-System-main/client/src/pages/StudentExamPage.tsx): Ensures `flushAndFinishRef.current()` completes before `mediaSession.stopAll()` on unmount/leave-exam as well as submit, termination, and force-terminate.
- **Server Delivery, Signed Stream URL & Pure-JS WebM Fixer**:
  - [webmFixer.ts](file:///d:/Online-Exam-Monitoring-System-main/server/src/utils/webmFixer.ts): Pure-JS EBML/WebM inspector and fixer that writes `Info.Duration` and `Segment.Cues` seek index into MediaRecorder WebM files.
  - [recordingService.ts](file:///d:/Online-Exam-Monitoring-System-main/server/src/services/recordingService.ts): Applies `fixWebmDurationAndCues` on `saveCompleteRecording` and `finishRecording`; adds `signRecordingStreamUrl` / `verifyRecordingStreamSignature` (10-minute HMAC-SHA256 expiry bound to `recordingId`, `userId`, `role`).
  - [recordings.routes.ts](file:///d:/Online-Exam-Monitoring-System-main/server/src/routes/recordings.routes.ts) & [app.ts](file:///d:/Online-Exam-Monitoring-System-main/server/src/app.ts): Uses `express.raw({ type: () => true })` for raw uploads; excludes video stream routes from `compression()`; adds `GET /api/recordings/:recordingId/stream-url`; adds `HEAD` + `GET` Range support (`206`, `200`, `416`, `Accept-Ranges: bytes`, `Cache-Control: private, max-age=300, no-transform`), debounced `Recording_Access_Log`, and structured JSON error codes (`RECORDING_NOT_FOUND`, `FILE_MISSING`, `STILL_PROCESSING`, `EXPIRED`, `FORBIDDEN`, `UNSUPPORTED_FORMAT`).
  - [repairRecordings.ts](file:///d:/Online-Exam-Monitoring-System-main/server/src/scripts/repairRecordings.ts): Read-only-first (`--dry-run` default) inspection/repair script; dry-run on `proctoriq` confirmed `recording_id = 11` (session `57`) is `UNRECOVERABLE_NO_EBML_HEADER` (`WOULD_MARK_FAILED`).
- **Player (`RecordingPlayer.tsx`)**:
  - [RecordingPlayer.tsx](file:///d:/Online-Exam-Monitoring-System-main/client/src/components/recording/RecordingPlayer.tsx): Uses short-lived signed URLs from `/stream-url` with automatic pre-expiry refresh preserving `currentTime` and play state; separates all error states (`"Recording file is missing"`, `"Recording is still processing"`, `"Recording expired"`, `"You do not have access"`, `"This recording could not be saved (the camera stopped before upload finished)"`, `"Recording file is corrupted or unsupported"`, `"Network error"` with Retry only for network errors); omits `<video>` completely when file is missing or status is terminal.

---

## 3. Verification Results (TEST Environment: `exam_monitoring_test`, `:4001`, `:5174` Production Preview + Vite Proxy)

- **Typecheck / Lint / Build**:
  - `npm run typecheck`: **PASS** (exit `0`)
  - `npm run lint`: **PASS** (`0` errors, 1 pre-existing warning in `Skeleton.tsx`)
  - `npm run build`: **PASS** (`2843` modules)
- **Vitest API & Client Unit Suites**: **50 passed, 0 failed** (`6/6` files: `recording.api.test.ts` 11/11, `snapshotAccess.api.test.ts` 8/8, `examsLifecycle.api.test.ts` 10/10, `detectors.unit.test.ts` 9/9, `heatmapMatrix.unit.test.ts` 7/7, `connectionStatusDerivation.unit.test.ts` 5/5).
- **Multi-Chunk Recording + Seeking + 2x + Range + Network Drop E2E**:
  - `session1 = 91362`: `status = READY`, `size_bytes = 990411`, `duration_ms = 26164`, `hasEBML = true`, `hasSegment = true`, `hasInfo = true`, `hasTracks = true`, `hasCues = true`, `hasDuration = true`.
  - **Vite Proxy Range Tests** (`http://localhost:5174/api/recordings/:id/stream`):
    - `Range: bytes=0-1023` -> `206`, `Accept-Ranges: bytes`, `Content-Range: bytes 0-1023/990411`, `Content-Length: 1024`, `Content-Type: video/webm`.
    - `Range: bytes=2048-4095` -> `206`, `Content-Range: bytes 2048-4095/990411`, `Content-Length: 2048`.
    - `Range: bytes=999999999-999999999` -> `416`.
    - `HEAD` -> `200`, `Accept-Ranges: bytes`.
    - Student token -> `403`; unauthenticated -> `401`.
  - **Player Playback**: `readyState = 4`, finite `duration = 26.164`, `playbackRate = 2`, seeked `currentTime = 7.600712`, `videoWidth = 640`, `error = null`.
  - **Error States**: Missing file rendered `"Recording file is missing"` with `0` `<video>` elements; `FAILED` status rendered `"This recording could not be saved (the camera stopped before upload finished)."`.
  - **Network Drop Recovery**: Aborted chunk uploads for `11.5s`, restored & dispatched `online`, submitted -> `status = READY`, `size_bytes = 293131`, `hasEBML = true`, `hasCues = true`, `hasDuration = true`.
- **Regressions & Cleanup**:
  - Penalty (`trust_score = 90` on `COPY_PASTE`), snapshot (`CAPTURED`), and media release (`liveTracksBeforeSubmit = 2` -> `liveTracksAfterSubmit = 0`) all passed.
  - All test rows and `uploads-test` files deleted. Real `proctoriq` counts (`Exam_Sessions = 57`, `Proctoring_Logs = 325`, `Exam_Recordings = 1`) and `server/uploads` (`135` files, `16,397,288` bytes) confirmed unchanged.

---

## 4. What Could Not Be Verified

- **Physical webcam & microphone hardware**: Browser tests used Chromium's synthetic fake camera and fake microphone (`--use-fake-device-for-media-stream`).
- **Recovery of old session 57 recording (`recording_id = 11`)**: Its stored file (`211,763` bytes) was captured before the IndexedDB chunk-retention fix and permanently lacks Chunk 0's EBML header/Tracks (`UNRECOVERABLE_NO_EBML_HEADER`). Note that `repairRecordings.ts --apply` has **not** been run on `proctoriq` yet (awaiting your approval if you want `recording_id = 11` marked `FAILED`).
- **Timeout / Proctor force-terminate end paths & 10-minute natural token expiry**: Only submit + unmount paths were exercised with live MediaRecorder in this run; timeout/force-terminate share `flushAndFinishRef.current().finally(() => mediaSession.stopAll())` by inspection.
