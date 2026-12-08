import { pool, executeSql, queryRows } from '../config/db.js';
import { env } from '../config/env.js';
import { getStorageAdapter } from '../storage/index.js';
import { fixWebmDurationAndCues, inspectWebm } from '../utils/webmFixer.js';
import type { ExamRecordingRow } from '../services/recordingService.js';

async function main() {
  const apply = process.argv.includes('--apply');
  console.log(`[repairRecordings] DB=${env.DB_NAME} mode=${apply ? 'APPLY' : 'DRY_RUN (read-only)'}`);

  const rows = await queryRows<ExamRecordingRow[]>(
    'SELECT * FROM Exam_Recordings ORDER BY recording_id ASC'
  );
  console.log(`[repairRecordings] Found ${rows.length} Exam_Recordings row(s).`);

  const adapter = getStorageAdapter();
  const report: Array<Record<string, unknown>> = [];

  for (const rec of rows) {
    const exists = rec.file_path ? await adapter.exists(rec.file_path) : false;
    if (!exists) {
      const action = apply ? 'MARKED_FAILED' : 'WOULD_MARK_FAILED';
      if (apply && rec.status !== 'FAILED') {
        await executeSql(`UPDATE Exam_Recordings SET status = 'FAILED' WHERE recording_id = ?`, [
          rec.recording_id,
        ]);
      }
      report.push({
        recordingId: rec.recording_id,
        sessionId: rec.session_id,
        status: rec.status,
        reason: 'FILE_MISSING',
        action,
      });
      continue;
    }

    const res = await adapter.get(rec.file_path);
    const parts: Buffer[] = [];
    for await (const chunk of res.stream) {
      parts.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk));
    }
    const buf = Buffer.concat(parts);

    if (buf.length === 0) {
      const action = apply ? 'MARKED_FAILED' : 'WOULD_MARK_FAILED';
      if (apply && rec.status !== 'FAILED') {
        await executeSql(`UPDATE Exam_Recordings SET status = 'FAILED', size_bytes = 0 WHERE recording_id = ?`, [
          rec.recording_id,
        ]);
      }
      report.push({
        recordingId: rec.recording_id,
        sessionId: rec.session_id,
        status: rec.status,
        reason: 'EMPTY_FILE',
        action,
      });
      continue;
    }

    const inspection = inspectWebm(buf);
    if (!inspection.isValidWebm) {
      const action = apply ? 'MARKED_FAILED' : 'WOULD_MARK_FAILED';
      if (apply && rec.status !== 'FAILED') {
        await executeSql(`UPDATE Exam_Recordings SET status = 'FAILED' WHERE recording_id = ?`, [
          rec.recording_id,
        ]);
      }
      report.push({
        recordingId: rec.recording_id,
        sessionId: rec.session_id,
        status: rec.status,
        sizeBytes: buf.length,
        reason: 'UNRECOVERABLE_NO_EBML_HEADER',
        inspection,
        action,
      });
      continue;
    }

    if (!inspection.hasDuration || !inspection.hasCues) {
      const fixed = fixWebmDurationAndCues(buf, Number(rec.duration_ms) || 0);
      const action = apply && fixed.modified ? 'REPAIRED_WEBM' : 'WOULD_REPAIR_WEBM';
      if (apply && fixed.modified) {
        await adapter.put(rec.file_path, fixed.buffer, { contentType: rec.mime_type || 'video/webm' });
        const newDur = fixed.inspection.durationMs || Number(rec.duration_ms) || 0;
        await executeSql(
          `UPDATE Exam_Recordings SET size_bytes = ?, duration_ms = ?, status = 'READY' WHERE recording_id = ?`,
          [fixed.buffer.length, newDur, rec.recording_id]
        );
      }
      report.push({
        recordingId: rec.recording_id,
        sessionId: rec.session_id,
        status: rec.status,
        oldSizeBytes: buf.length,
        newSizeBytes: fixed.buffer.length,
        reason: 'MISSING_DURATION_OR_CUES',
        action,
      });
      continue;
    }

    report.push({
      recordingId: rec.recording_id,
      sessionId: rec.session_id,
      status: rec.status,
      sizeBytes: buf.length,
      reason: 'OK_VALID_AND_SEEKABLE',
      action: 'NONE',
    });
  }

  console.log(JSON.stringify(report, null, 2));
  await pool.end();
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
