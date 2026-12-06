# Snapshot & Recording Diagnosis Report (Session 44)

**Scope**: Read-only diagnosis of why `/admin/students/5/exams/44` displays `"No snapshot capture"` for all three violations (`COPY_PASTE`, `VOICE_DETECTED`, `FULLSCREEN_EXIT`) and `"No Video Recording Available"`. No application code was modified in this phase.

---

## Ranked Causes

1. **Rank 1 (Primary Code Bug — `VOICE_DETECTED` & all post-INSERT background snapshot uploads): `PATCH /api/logs/:logId/snapshot` ALWAYS fails with HTTP `409 DB_RULE_VIOLATION` because `trg_before_log_update` forbids updating `snapshot_url`.**
   - `client/src/hooks/useProctoring.ts` (`L228–238`) sends `POST /api/sessions/:sessionId/violation` **without** the snapshot first, then calls `violationReporter.uploadSnapshotInBackground(res.logId, snapshot)` (`client/src/proctoring/violationReporter.ts:L270–290`) which calls `PATCH /api/logs/${logId}/snapshot`.
   - `server/src/routes/logs.routes.ts` (`L52–58`) saves the JPEG to storage **first** (leaving an orphan file in `uploads/snapshots/...`), then runs `UPDATE Proctoring_Logs SET snapshot_url = ? WHERE id = ?`.
   - `db/migrations/004_snapshot_support.sql` (`L19–21`) defines `trg_before_log_update` (`BEFORE UPDATE ON Proctoring_Logs`) which raises `SQLSTATE 45000`:
     > `Proctoring_Logs is immutable: forensic violation fields cannot be modified.`
   - `violationReporter.ts` (`L286–288`) catches the `409 Conflict` with `console.warn` and swallows it, leaving `Proctoring_Logs.snapshot_url = NULL` in MySQL.

2. **Rank 2 (By-Design Code Gap — `COPY_PASTE` & `FULLSCREEN_EXIT`): Browser-event violations never pass a `snapshot` argument to `reportViolation()`.**
   - In `client/src/hooks/useProctoring.ts`, `TAB_SWITCH` (`L349, L357`), `FULLSCREEN_EXIT` (`L378`), `COPY_PASTE` (`L386`), and `DEVTOOLS_OPEN` (`L421, L450`) call `reportViolation(code, evidenceMeta)` with **no 3rd `snapshot` argument**.
   - `useProctoring.ts` (`L229`) gates background upload on `if (res.logId && snapshot)`. Therefore, `COPY_PASTE` and `FULLSCREEN_EXIT` never attempt a webcam capture or snapshot upload.

3. **Rank 3 (Cross-Origin Test/Split-Origin Blocker): `Idempotency-Key` header is blocked by CORS preflight when `VITE_API_URL` is cross-origin.**
   - `violationReporter.ts` (`L168, L194`) sends `'Idempotency-Key'` on `POST /api/sessions/:sessionId/violation`.
   - `server/src/middleware/cors.ts` (`L27`) only allows `Access-Control-Allow-Headers: Content-Type,Authorization`, causing cross-origin preflight rejections (`net::ERR_FAILED`) in split-origin setups (observed on `:5174` → `:4001`).

4. **Rank 4 (Session 44 Camera/Recorder Absence — `Exam_Recordings` = 0 rows):**
   - `Exams` row `id = 5` has `record_video = 1`, `record_audio = 0`, yet `Exam_Recordings` has **0 rows** for `session_id = 44` (`started_at: 2026-12-06T00:39:02.000Z`, `ended_at: 2026-12-06T00:40:00.000Z`).
   - Because `Exam_Recordings` has no row despite `record_video = 1` and a 58-second session, video recording did not complete/upload (or no live video track was available/recorded during session 44).

---

## Detailed Findings by Item

### 1. Session 44 Database & Storage State (Read-Only on `proctoriq`)

- **`Exam_Sessions` (`id = 44`)**: `exam_id = 5`, `student_id = 5`, `status = 'SUBMITTED'`, `trust_score = 60`, `started_at = 2026-12-06T00:39:02.000Z`, `ended_at = 2026-12-06T00:40:00.000Z`.
- **`Proctoring_Logs` (`session_id = 44`)**:
  | `log_id` | `code` | `snapshot_url` | `occurred_at` | `penalty_applied` |
  | :--- | :--- | :--- | :--- | :--- |
  | `305` | `COPY_PASTE` | `null` | `2026-12-06T00:39:09.000Z` | `10` |
  | `306` | `VOICE_DETECTED` | `null` | `2026-12-06T00:39:28.000Z` | `15` |
  | `307` | `FULLSCREEN_EXIT` | `null` | `2026-12-06T00:39:49.000Z` | `15` |
- **`Exam_Recordings` (`session_id = 44`)**: **0 rows** (does not exist).
- **Non-null `snapshot_url` check in `proctoriq`**: `15` rows exist across other sessions (all `sim-*` simulator rows); spot-checked newest 10 (`id` 313–322) and all 10 exist on disk in `server/uploads/snapshots/` with size `134` bytes each. Session 44 has **0** non-null `snapshot_url` values.

### 2. Violation Codes That Attempt Snapshot Capture

- **Attempt capture (pass `snapshot` to `reportViolation`)**:
  - `NO_FACE`, `MULTIPLE_FACES` (`client/src/hooks/useFaceDetection.ts`)
  - `PHONE_DETECTED` (`client/src/hooks/usePhoneDetection.ts`)
  - `VOICE_DETECTED` (`client/src/hooks/useVoiceDetection.ts:L72–88`, calls `captureWebcamSnapshotAsync(video, { violationCode: 'VOICE_DETECTED' })` with `captureWebcamSnapshot(video)` fallback)
- **Do NOT attempt capture (no `snapshot` argument passed in `client/src/hooks/useProctoring.ts`)**:
  - `COPY_PASTE` (`L386`)
  - `FULLSCREEN_EXIT` (`L378`)
  - `TAB_SWITCH` (`L349, L357`)
  - `DEVTOOLS_OPEN` (`L421, L450`)

### 3. Client Capture Path (`client/src/utils/faceDetector.ts` & `useProctoring.ts`)

- `renderEvidenceToCanvas(video)` (`faceDetector.ts:L292–298`) returns `null` if `!video || video.readyState < 2 || !video.videoWidth || !video.videoHeight`.
- `captureWebcamSnapshotAsync` (`L389–415`) checks `isCanvasBlankOrSolid()` (variance `< 4` or alpha `< 50`) and retries once after `300ms`; if `renderEvidenceToCanvas` still returns `null`, it returns `null` (otherwise `canvas.toDataURL('image/jpeg', 0.7)`).
- **Order of operations**: `useProctoring.ts` (`L175–238`) sends `POST /api/sessions/:sessionId/violation` **before** uploading the snapshot. It does **not** include `snapshot` in the `POST` body; instead it awaits `res.logId` and calls `violationReporter.uploadSnapshotInBackground(res.logId, snapshot)` afterward.

### 4. Upload Path (`violationReporter.ts` & `server/src/routes/logs.routes.ts`)

- **URL & Method**: `PATCH /api/logs/${logId}/snapshot` with JSON `{ snapshot: <dataUrl> }` (`violationReporter.ts:L279–282`).
- **Size limits**: `express.json({ limit: '10mb' })` in `server/src/app.ts:L63`; `MAX_SNAPSHOT_BYTES` = 2 MB (`2097152` bytes) in `server/src/routes/sessions.routes.ts:L121–123`.
- **Auth & Field names**: Bearer JWT (`STUDENT` owner or `PROCTOR`/`ADMIN`); field name `snapshot` matches `snapshotBodySchema` in `logs.routes.ts:L20–22`.
- **Failure**: `logs.routes.ts:L54–57` attempts `UPDATE Proctoring_Logs SET snapshot_url = ? WHERE id = ?`, which `trg_before_log_update` (`db/migrations/004_snapshot_support.sql:L19–21`) rejects with HTTP **`409 Conflict` (`DB_RULE_VIOLATION`)**. `violationReporter.ts:L286–288` logs a warning and discards the error.
- **CORS**: Cross-origin `POST /api/sessions/:sessionId/violation` requests are blocked by CORS preflight because `server/src/middleware/cors.ts:L27` omits `Idempotency-Key` from `Access-Control-Allow-Headers`.

### 5. Serving Path (`ExamScorecardPage.tsx`, `EvidenceImage.tsx`, `snapshots.routes.ts`)

- `server/src/services/studentAuditService.ts:L590, L605` wraps non-null `snapshot_url` values with `generateSignedSnapshotUrl(rawSnap, logId)` → `/api/snapshots/signed?expires=...&logId=...&sig=...&key=...`.
- `client/src/pages/ExamScorecardPage.tsx:L458–477` renders `<EvidenceImage src={item.snapshotUrl} />` when `item.snapshotUrl` is truthy, and renders `"No snapshot capture"` when `item.snapshotUrl` is `null`/falsy.
- `EvidenceImage.tsx` (`L97–119, L224–250`) fetches the URL with `Authorization: Bearer <token>` and converts it to a blob URL. If that fetch fails (e.g. `401` / `404`), `EvidenceImage` displays `"Snapshot unavailable / Optical frame could not be retrieved"` with a **Retry** button — it does **not** fall back to `"No snapshot capture"`. In session 44, `"No snapshot capture"` appeared because `Proctoring_Logs.snapshot_url` is `NULL` in the database.

### 6. Was the Camera Active During Session 44?

- The `events` table has **0 rows** matching session `44`, and `Exam_Recordings` has **0 rows** despite `Exams.record_video = 1`.
- `Proctoring_Logs.log_id = 306` (`VOICE_DETECTED`) contains microphone `evidence_meta` (`bandEnergy`, `noiseFloor`, `speechRatio`, `speechSeconds: 4`), proving the microphone was live, while the absence of any `Exam_Recordings` row indicates video recording did not succeed or no video track was recorded. However, even if the camera **was** active at `00:39:28`, `VOICE_DETECTED` still could not have saved `snapshot_url` because `PATCH /api/logs/306/snapshot` is unconditionally blocked by `trg_before_log_update` (`409 DB_RULE_VIOLATION`).

### 7. TEST Environment Reproduction (`exam_monitoring_test`, `:4001`, `:5174`, Fake Camera & Mic)

1. **Full browser session (`examId = 972`, `sessionId = 91340`)**:
   - Fake camera active: `video.readyState = 4`, `videoWidth = 640`, `videoHeight = 480`, `paused = false`; `canvas.toDataURL('image/jpeg', 0.7)` produced `8119` bytes; `Exam_Recordings` saved `764296` bytes (`status = 'READY'`).
   - Browser `POST http://localhost:4001/api/sessions/91340/violation` failed with CORS preflight error on `idempotency-key`.
2. **Same-origin / API + Scorecard reproduction (`examId = 975`, `sessionId = 91342`)**:
   - Captured `9171`-byte JPEG from the live fake-camera `<video>`.
   - `POST /api/sessions/91342/violation` for `COPY_PASTE`, `VOICE_DETECTED`, `FULLSCREEN_EXIT`: all returned **`201 Created`** (`log_id` `306`, `307`, `308`).
   - `PATCH /api/logs/307/snapshot` (for `VOICE_DETECTED`) returned **`409 Conflict`**:
     ```json
     {"success":false,"data":null,"error":{"code":"DB_RULE_VIOLATION","message":"Proctoring_Logs is immutable: forensic violation fields cannot be modified."}}
     ```
   - `Proctoring_Logs.snapshot_url` remained **`null`** for all 3 rows; `/admin/students/4/exams/91342` displayed `0` images and **`3` `"No snapshot capture"`** placeholders.
3. **Cleanup & Real App Invariance Confirmed**:
   - All test rows (`91340`, `91342`, exams `972`, `975`) and test upload artifacts were deleted.
   - Real `proctoriq` DB counts verified unchanged: `Exam_Sessions = 56`, `Proctoring_Logs = 322`, `Exam_Recordings = 0`.
   - Real `server/uploads` verified unchanged: `131` files, `16,125,674` bytes.
