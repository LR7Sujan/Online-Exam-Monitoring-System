# Recording Playback & Streaming Diagnosis (Session 57)

**Scope**: Read-only diagnosis of why `/admin/students/65/exams/57` fails to play the Webcam Exam Recording and displays `"Unable to stream recording. The video stream or network connection encountered an interruption."`

---

## Ranked Causes

1. **Rank 1 (Root Cause of Unplayable File — Data Loss During Finalization): `recordingQueue.ts` deletes uploaded chunks `0..N-1` from IndexedDB, then `useExamRecorder.ts` overwrites the server recording with only the headerless final chunk.**
   - `useExamRecorder.ts` (`L75–78`, `L140–152`) records 10-second chunks (`MediaRecorder.start(10000)`). Only **Chunk 0** contains the WebM EBML header (`1A 45 DF A3`), `Segment`, `Info`, and `Tracks`; subsequent chunks (`1..N`) are raw Matroska continuation clusters.
   - `recordingQueue.ts` (`L133–138`) deletes each chunk from IndexedDB (`store.delete(chunk.id)`) as soon as `PUT /api/sessions/:id/recording/chunks/:index` succeeds.
   - At exam end, `useExamRecorder.ts:L210–224` calls `getAllSessionChunkBlobs(sessionId)`, which only returns the **last** un-uploaded chunk (Chunk 6, `211,763` bytes), wraps that single headerless chunk in `new Blob(allBlobs, { type: 'video/webm' })`, and `POST`s it to `/api/sessions/57/recording/upload`.
   - `recordingService.ts:L233–237` writes that single tail chunk to `recordings/3/57/recording.webm` and calls `adapter.deletePrefix(chunksPrefix)`, permanently deleting Chunks `0..5` (including Chunk 0's WebM header).
   - **Result**: `recordings/3/57/recording.webm` starts at raw mid-stream bytes `43cb810a5f...` with **no EBML header, no Segment, no Info, no Tracks, and no Cues**. Chromium rejects it with `MEDIA_ERR_SRC_NOT_SUPPORTED` (`error.code = 4`).

2. **Rank 2 (Chunk Upload Body-Parser Bug in Test/Dev): `PUT /api/sessions/:id/recording/chunks/:index` can fail with HTTP `500` when `req.body` is `{}` instead of `Buffer`.**
   - Observed in TEST environment (`task-4203`): `PUT /api/sessions/91340/recording/chunks/0` returned `500 INTERNAL_SERVER_ERROR`: `"The first argument must be of type string or an instance of Buffer, ArrayBuffer, or Array or an Array-like Object. Received an instance of Object"`.
   - Using `express.raw({ type: ['video/webm', 'application/octet-stream', '*/*'] })` after `express.json()` can leave `req.body` unparsed as an object for certain `Content-Type` headers (e.g. `video/webm;codecs=vp9` or proxied headers) unless `type: () => true` or explicit `Buffer.isBuffer(req.body)` handling is enforced.

3. **Rank 3 (Player Error Masking & Auth/Delivery Gaps):**
   - `RecordingPlayer.tsx` (`L695–718`) catches every `<video>` error into a single `hasError` boolean and renders `"Unable to stream recording. The video stream or network connection encountered an interruption."` with `"Retry Stream"`, even when the error is `MEDIA_ERR_SRC_NOT_SUPPORTED` (corrupt/unrecoverable file) or HTTP `404`/`403`/`401`/`410`.
   - `RecordingPlayer.tsx` (`L143`) embeds the full long-lived user JWT in the `<video src>` query string (`?token=...`) instead of a short-lived signed stream URL, and does not refresh expired tokens mid-playback.
   - `recordings.routes.ts` (`L229–302`) has no `HEAD` handler, sets no `Cache-Control: private, no-transform`, and logs a `Recording_Access_Log` row on every `206` byte-range seek instead of once per viewing session.

4. **Rank 4 (Lack of WebM Seeking Cues / Duration Metadata):**
   - Browser `MediaRecorder` WebM streams frequently omit `Duration` and `Cues` (seek index), causing `video.duration === Infinity` and broken seeking unless remuxed/patched or handled with stored `duration_ms`.

---

## Detailed Findings by Item

1. **Session 57 DB & Storage State (Read-Only on `proctoriq`)**:
   - `Exam_Sessions` (`id = 57`): `exam_id = 3`, `student_id = 65`, `status = 'SUBMITTED'`, `started_at = 2026-12-06T23:55:26.000Z`, `ended_at = 2026-12-06T23:56:35.000Z`.
   - `Exam_Recordings` (`recording_id = 11`, `session_id = 57`):
     - `status`: `'READY'`
     - `file_path`: `'recordings/3/57/recording.webm'`
     - `mime_type`: `'video/webm'`
     - `size_bytes`: `211763`
     - `duration_ms`: `66471`
     - `legal_hold`: `0`
     - `started_at`: `2026-12-06T23:55:39.000Z`
     - `finished_at`: `2026-12-06T23:56:35.000Z`
     - `expires_at`: `2027-01-05T23:56:35.000Z`
   - **File on disk**: `server/uploads/recordings/3/57/recording.webm` exists; size = **`211,763` bytes** (matches `size_bytes`, which is ~6.5s of 250 kbps video rather than 66.5s). No `chunks/` folder remains.

2. **Browser `<video>` Failure Evidence (`http://localhost:4000/api/recordings/11/stream`)**:
   - Request: `GET http://localhost:4000/api/recordings/11/stream?token=REDACTED`, header `range: bytes=0-`.
   - Response: **`206 Partial Content`**, `accept-ranges: bytes`, `content-type: video/webm`, `content-length: 211763`, `content-range: bytes 0-211762/211763`.
   - `<video>` error state:
     - `video.error.code = 4` (`MEDIA_ERR_SRC_NOT_SUPPORTED`)
     - `video.error.message = ""`
     - `video.networkState = 3` (`NETWORK_NO_SOURCE`)
     - `video.readyState = 0` (`HAVE_NOTHING`)

3. **Direct Stream Endpoint Range Test (`Range: bytes=0-1023`)**:
   - `Range: bytes=0-1023` with staff JWT returned **`206 Partial Content`**, `accept-ranges: bytes`, `content-range: bytes 0-1023/211763`, `content-length: 1024`, `content-type: video/webm`, `bytesReceived: 1024`.
   - Full `GET` without `Range` returned **`200 OK`**, `content-length: 211763`, `bytesReceived: 211763`.

4. **Player Authentication**:
   - `RecordingPlayer.tsx:L143` builds `${apiBase}/recordings/${recordingId}/stream?token=${encodeURIComponent(token)}` using the user's main auth JWT from `useAuthStore`. It is not using a short-lived signed stream token and has no mid-playback refresh.

5. **Vite Dev Proxy (`client/vite.config.ts`)**:
   - Proxies `/api` to `http://localhost:4000` (or `:4001` in test mode) with `changeOrigin: true`. Express `compression()` (`server/src/app.ts:L55`) does not skip `Range` or `video/webm` explicitly via `Cache-Control: no-transform`.

6. **File Structure Inspection (`ffprobe` unavailable; EBML byte scan)**:
   - `ffprobe` is not installed on the host `PATH`.
   - Binary EBML/Matroska inspection of `server/uploads/recordings/3/57/recording.webm` (`211,763` bytes):
     - Leading bytes: `43cb810a5f008600400298601b400003...`
     - `hasEBML (1a45dfa3)`: **`false`**
     - `hasSegment (18538067)`: **`false`**
     - `hasInfo (1549a966)`: **`false`**
     - `hasTracks (1654ae6b)`: **`false`**
     - `hasCues (1c53bb6b)`: **`false`**
     - `hasCluster (1f43b675)`: **`true`**

7. **Capture & Stop-All Ordering (`StudentExamPage.tsx`, `useExamRecorder.ts`, `recordingQueue.ts`)**:
   - `StudentExamPage.tsx` calls `await flushAndFinishRef.current()` before `mediaSession.stopAll()` on submit (`L257–261`), termination (`L308–309`), force-terminate (`L481–482`), and terminal-status effect (`L752–753`).
   - However, `recordingQueue.ts:L136` deletes each uploaded chunk from IndexedDB, so `useExamRecorder.ts:L210` (`getAllSessionChunkBlobs`) only sees the un-uploaded tail chunk and overwrites the server recording with that single chunk.

8. **Cleanup / Storage Path**:
   - No cleanup job removed session 57's file; `server/uploads/recordings/3/57/recording.webm` is present on disk (`211,763` bytes).

9. **Other Recordings**:
   - Total rows in `proctoriq.Exam_Recordings`: **`1`** (`recording_id = 11`, `session_id = 57`). Its file exists on disk (`211,763` bytes), is corrupted/headerless due to the chunk-deletion bug above, and cannot be recovered.
