import type { QueryClient } from '@tanstack/react-query';

export interface RecordingDeletedContext {
  recordingId: number;
  sessionId?: number | null;
  studentId?: number | null;
  examId?: number | null;
  deletedAt?: string | null;
  deletedByName?: string | null;
}

/**
 * Updates cached scorecard state in-place, removes stale recording-review cache,
 * and invalidates all recording-related queries across Scorecard, Student Profile,
 * Exam Detail, Admin Dashboard, and Notifications.
 */
export function invalidateRecordingQueries(
  queryClient: QueryClient,
  ctx: RecordingDeletedContext
): void {
  const { recordingId, sessionId, studentId, examId, deletedAt, deletedByName } = ctx;

  // 1. Remove recording-review query so unmounted/remounted player never serves stale metadata
  queryClient.removeQueries({
    predicate: (q) =>
      q.queryKey[0] === 'recording-review' &&
      Number(q.queryKey[1]) === Number(recordingId),
  });

  // 2. Update any matching session-scorecard cache entries immediately (handles string or number sessionId)
  queryClient.setQueriesData<Record<string, unknown>>(
    {
      predicate: (q) =>
        q.queryKey[0] === 'session-scorecard' &&
        (sessionId == null || String(q.queryKey[1]) === String(sessionId)),
    },
    (old) => {
      if (!old || typeof old !== 'object') return old;
      const existingRec =
        old.recording && typeof old.recording === 'object'
          ? (old.recording as Record<string, unknown>)
          : {};
      const dateStr = deletedAt
        ? new Date(deletedAt).toLocaleString()
        : new Date().toLocaleString();
      const byStr = deletedByName ? ` by ${deletedByName}` : '';
      return {
        ...old,
        recording: {
          ...existingRec,
          hasRecording: false,
          recordingId: null,
          status: 'DELETED',
          deletedAt: deletedAt ?? new Date().toISOString(),
          deletedByName: deletedByName ?? null,
          message: `This recording was deleted on ${dateStr}${byStr}.`,
        },
      };
    }
  );

  // 3. Invalidate all affected queries so every mounted/background screen refreshes
  if (sessionId != null) {
    void queryClient.invalidateQueries({
      predicate: (q) =>
        q.queryKey[0] === 'session-scorecard' &&
        String(q.queryKey[1]) === String(sessionId),
    });
  } else {
    void queryClient.invalidateQueries({ queryKey: ['session-scorecard'] });
  }

  void queryClient.invalidateQueries({ queryKey: ['session-recording'] });

  if (studentId != null) {
    void queryClient.invalidateQueries({
      predicate: (q) =>
        (q.queryKey[0] === 'student-sessions' || q.queryKey[0] === 'student-profile') &&
        String(q.queryKey[1]) === String(studentId),
    });
  } else {
    void queryClient.invalidateQueries({ queryKey: ['student-sessions'] });
    void queryClient.invalidateQueries({ queryKey: ['student-profile'] });
  }

  if (examId != null) {
    void queryClient.invalidateQueries({
      predicate: (q) =>
        q.queryKey[0] === 'admin-exam-detail' &&
        String(q.queryKey[1]) === String(examId),
    });
  } else {
    void queryClient.invalidateQueries({ queryKey: ['admin-exam-detail'] });
  }

  void queryClient.invalidateQueries({ queryKey: ['admin-exams-overview'] });
  void queryClient.invalidateQueries({ queryKey: ['admin-recording-storage'] });
  void queryClient.invalidateQueries({ queryKey: ['notifications'] });
}
