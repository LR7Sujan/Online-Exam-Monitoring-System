import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import request from 'supertest';
import type { RowDataPacket } from 'mysql2/promise';
import { createApp } from '../src/app.js';
import { executeSql, queryRows } from '../src/config/db.js';
import { clearViolationDebounceCache } from '../src/services/violationGuard.js';

function buildQuestions(count: number) {
  return Array.from({ length: count }, (_, idx) => ({
    questionText: `Strict Proctoring Q${idx + 1}`,
    optionA: 'Option A',
    optionB: 'Option B',
    optionC: 'Option C',
    optionD: 'Option D',
    correctOption: 'A' as const,
    marks: 5,
  }));
}

describe('Strict Proctoring: Behavior Warning Budget & Termination API Tests', () => {
  const app = createApp();

  let adminToken: string;
  let proctorToken: string;
  const createdSessionIds: number[] = [];
  const createdUserIds: number[] = [];
  const createdExamIds: number[] = [];

  async function createTestStudent() {
    const email = `strict.student.${Date.now()}.${Math.floor(Math.random() * 10000)}@proctoriq.io`;
    const res = await request(app)
      .post('/api/auth/register')
      .send({
        email,
        password: 'Password123!',
        fullName: 'Strict Test Student',
        role: 'STUDENT',
      });
    expect(res.status).toBe(201);
    createdUserIds.push(res.body.data.user.id);
    return { token: res.body.data.token as string, id: res.body.data.user.id as number };
  }

  async function createExamWithQuestions(questionCount: number, minTrustScore = 10) {
    const res = await request(app)
      .post('/api/exams')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        title: `Strict Budget Exam ${questionCount}q ${Date.now()}`,
        description: 'Automated test exam for strict proctoring warning budget',
        durationMinutes: 60,
        minTrustScore,
        startWindow: new Date(Date.now() - 3600000).toISOString(),
        endWindow: new Date(Date.now() + 86400000).toISOString(),
        isPublished: true,
        questions: buildQuestions(questionCount),
      });
    expect(res.status).toBe(201);
    createdExamIds.push(res.body.data.id);
    return res.body.data.id as number;
  }

  beforeAll(async () => {
    const adminRes = await request(app)
      .post('/api/auth/login')
      .send({ email: 'admin@proctoriq.io', password: 'ProctorIQ#2026' });
    expect(adminRes.status).toBe(200);
    adminToken = adminRes.body.data.token;

    const proctorRes = await request(app)
      .post('/api/auth/login')
      .send({ email: 'proctor@proctoriq.io', password: 'ProctorIQ#2026' });
    expect(proctorRes.status).toBe(200);
    proctorToken = proctorRes.body.data.token;
  });

  afterAll(async () => {
    for (const sid of createdSessionIds) {
      await executeSql('DELETE FROM Session_Warnings WHERE session_id = ?', [sid]).catch(() => {});
      await executeSql('DELETE FROM Notifications WHERE session_id = ?', [sid]).catch(() => {});
    }
    for (const uid of createdUserIds) {
      await executeSql('DELETE FROM Users WHERE id = ?', [uid]).catch(() => {});
    }
  });

  it('computes max_behavior_warnings = MAX(1, FLOOR(question_count / 5)) for 3, 5, 7, 10, 15, 20 questions', async () => {
    const cases: Array<[number, number]> = [
      [3, 1],
      [5, 1],
      [7, 1],
      [10, 2],
      [15, 3],
      [20, 4],
    ];

    for (const [qCount, expectedBudget] of cases) {
      const student = await createTestStudent();
      const examId = await createExamWithQuestions(qCount);
      const startRes = await request(app)
        .post('/api/sessions/start')
        .set('Authorization', `Bearer ${student.token}`)
        .send({ examId });

      expect(startRes.status).toBe(201);
      createdSessionIds.push(startRes.body.data.id);
      expect(startRes.body.data.max_behavior_warnings).toBe(expectedBudget);
      expect(startRes.body.data.behavior_warning_count).toBe(0);
    }
  });

  it('issues Warning 1..N of N, ignores non-counting codes in budget, deduplicates idempotency keys, handles concurrent events, and terminates on N+1', async () => {
    const student = await createTestStudent();
    // 10 questions => max_behavior_warnings = 2; minTrustScore = 10 so trust score doesn't terminate early
    const examId = await createExamWithQuestions(10, 10);
    const startRes = await request(app)
      .post('/api/sessions/start')
      .set('Authorization', `Bearer ${student.token}`)
      .send({ examId });

    expect(startRes.status).toBe(201);
    const sessionId = startRes.body.data.id as number;
    createdSessionIds.push(sessionId);
    expect(startRes.body.data.max_behavior_warnings).toBe(2);

    // 1. Non-counting violation (TAB_SWITCH) should NOT consume behavior_warning_count
    clearViolationDebounceCache();
    const tabRes = await request(app)
      .post(`/api/sessions/${sessionId}/violation`)
      .set('Authorization', `Bearer ${student.token}`)
      .send({ code: 'TAB_SWITCH', idempotencyKey: `idem-tab-${Date.now()}` });

    expect(tabRes.status).toBe(201);
    expect(tabRes.body.data.behavior_warning_count).toBe(0);
    expect(tabRes.body.data.max_behavior_warnings).toBe(2);
    expect(tabRes.body.data.warning.message).not.toContain('Warning 1 of 2');

    const ack0 = await request(app)
      .post(`/api/sessions/${sessionId}/warnings/${tabRes.body.data.warning.warningId}/ack`)
      .set('Authorization', `Bearer ${student.token}`)
      .send({});
    expect(ack0.status).toBe(200);
    // Expire grace window in DB
    await executeSql(
      'UPDATE Exam_Sessions SET last_warning_ack_at = DATE_SUB(NOW(), INTERVAL 10 SECOND) WHERE id = ?',
      [sessionId]
    );

    // 2. First counting violation (HEAD_TURN_LEFT) => Warning 1 of 2, plus idempotency retry
    clearViolationDebounceCache();
    const idemKey1 = `idem-head-left-${Date.now()}`;
    const v1Res = await request(app)
      .post(`/api/sessions/${sessionId}/violation`)
      .set('Authorization', `Bearer ${student.token}`)
      .set('Idempotency-Key', idemKey1)
      .send({ code: 'HEAD_TURN_LEFT' });

    expect(v1Res.body).toMatchObject({ success: true });
    expect(v1Res.status).toBe(201);
    expect(v1Res.body.data.behavior_warning_count).toBe(1);
    expect(v1Res.body.data.warningText).toBe('Warning 1 of 2');
    expect(v1Res.body.data.warning.message).toContain('Warning 1 of 2');

    // Retry with same Idempotency-Key must not double count
    const v1Retry = await request(app)
      .post(`/api/sessions/${sessionId}/violation`)
      .set('Authorization', `Bearer ${student.token}`)
      .set('Idempotency-Key', idemKey1)
      .send({ code: 'HEAD_TURN_LEFT' });

    expect(v1Retry.status).toBe(201);
    expect(v1Retry.body.data.deduplicated).toBe(true);
    expect(v1Retry.body.data.behavior_warning_count).toBe(1);

    await request(app)
      .post(`/api/sessions/${sessionId}/warnings/${v1Res.body.data.warning.warningId}/ack`)
      .set('Authorization', `Bearer ${student.token}`)
      .send({});
    await executeSql(
      'UPDATE Exam_Sessions SET last_warning_ack_at = DATE_SUB(NOW(), INTERVAL 10 SECOND) WHERE id = ?',
      [sessionId]
    );

    // 3. Two simultaneous counting events => only ONE counts (Warning 2 of 2)
    clearViolationDebounceCache();
    const [simA, simB] = await Promise.all([
      request(app)
        .post(`/api/sessions/${sessionId}/violation`)
        .set('Authorization', `Bearer ${student.token}`)
        .send({ code: 'HEAD_TURN_RIGHT', idempotencyKey: `idem-sim-a-${Date.now()}` }),
      request(app)
        .post(`/api/sessions/${sessionId}/violation`)
        .set('Authorization', `Bearer ${student.token}`)
        .send({ code: 'LIP_MOVEMENT', idempotencyKey: `idem-sim-b-${Date.now()}` }),
    ]);

    const accepted = [simA, simB].filter((r) => !r.body.data.ignored);
    const ignored = [simA, simB].filter((r) => r.body.data.ignored);
    expect(accepted).toHaveLength(1);
    expect(ignored).toHaveLength(1);
    expect(accepted[0].body.data.behavior_warning_count).toBe(2);
    expect(accepted[0].body.data.warningText).toBe('Warning 2 of 2');

    // Verify live monitor exposes "Warnings 2 of 2" fields
    const monitorRes = await request(app)
      .get('/api/proctor/live-monitor')
      .set('Authorization', `Bearer ${proctorToken}`);
    expect(monitorRes.status).toBe(200);
    const tileRow = (monitorRes.body.data as Array<Record<string, unknown>>).find(
      (r) => Number(r.session_id) === sessionId
    );
    expect(tileRow).toBeDefined();
    expect(Number(tileRow?.behavior_warning_count)).toBe(2);
    expect(Number(tileRow?.max_behavior_warnings)).toBe(2);

    await request(app)
      .post(`/api/sessions/${sessionId}/warnings/${accepted[0].body.data.warning.warningId}/ack`)
      .set('Authorization', `Bearer ${student.token}`)
      .send({});
    await executeSql(
      'UPDATE Exam_Sessions SET last_warning_ack_at = DATE_SUB(NOW(), INTERVAL 10 SECOND) WHERE id = ?',
      [sessionId]
    );

    // 4. Next counting violation (N + 1 = 3rd) => TERMINATED_CHEATING with BEHAVIOR_WARNING_LIMIT
    clearViolationDebounceCache();
    const termKey = `idem-term-${Date.now()}`;
    const termRes = await request(app)
      .post(`/api/sessions/${sessionId}/violation`)
      .set('Authorization', `Bearer ${student.token}`)
      .set('Idempotency-Key', termKey)
      .send({ code: 'HEAD_LOOK_UP' });

    expect(termRes.status).toBe(201);
    expect(termRes.body.data.status).toBe('TERMINATED_CHEATING');
    expect(termRes.body.data.termination_reason).toBe('BEHAVIOR_WARNING_LIMIT');
    expect(termRes.body.data.result).toBeTruthy();

    // Retry termination with same Idempotency-Key returns cached result
    const termRetry = await request(app)
      .post(`/api/sessions/${sessionId}/violation`)
      .set('Authorization', `Bearer ${student.token}`)
      .set('Idempotency-Key', termKey)
      .send({ code: 'HEAD_LOOK_UP' });
    expect(termRetry.status).toBe(201);
    expect(termRetry.body.data.deduplicated).toBe(true);

    // Verify Results has exactly 1 DISQUALIFIED row with 0 score
    const results = await queryRows<RowDataPacket[]>(
      'SELECT raw_score, percentage, integrity_status FROM Results WHERE session_id = ?',
      [sessionId]
    );
    expect(results).toHaveLength(1);
    expect(results[0].integrity_status).toBe('DISQUALIFIED');
    expect(Number(results[0].raw_score)).toBe(0);

    // Wait briefly for setImmediate notification insert
    await new Promise((r) => setTimeout(r, 150));
    const notifs = await queryRows<RowDataPacket[]>(
      "SELECT type, title, message FROM Notifications WHERE session_id = ? AND type = 'TERMINATION'",
      [sessionId]
    );
    expect(notifs.length).toBeGreaterThanOrEqual(1);

    // Scorecard exposes behaviorWarningCount, maxBehaviorWarnings, and terminationReason
    const scorecardRes = await request(app)
      .get(`/api/sessions/${sessionId}/scorecard`)
      .set('Authorization', `Bearer ${proctorToken}`);
    expect(scorecardRes.status).toBe(200);
    expect(scorecardRes.body.data.integrity.maxBehaviorWarnings).toBe(2);
    expect(scorecardRes.body.data.integrity.behaviorWarningCount).toBe(2);
    expect(scorecardRes.body.data.integrity.terminationReason).toBe('BEHAVIOR_WARNING_LIMIT');

    // Proctoring_Logs immutability trigger still blocks DELETE
    await expect(
      executeSql('DELETE FROM Proctoring_Logs WHERE session_id = ?', [sessionId])
    ).rejects.toThrow();
  });

  it('validates & persists per-exam strict settings, isolates running sessions, and never warns/terminates ADVISORY_ONLY accommodated students', async () => {
    // 1. Invalid threshold / budget rejected by Zod with 400
    const badRes = await request(app)
      .post('/api/exams')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        title: `Bad Strict Settings ${Date.now()}`,
        durationMinutes: 30,
        minTrustScore: 50,
        behaviorWarningBudget: 0,
        behaviorThresholds: { yawDeg: 2, pitchUpDeg: 15, pitchDownDeg: 18, lipApertureDelta: 0.035, jawOpenDelta: 0.08, consecutiveFrames: 3 },
      });
    expect(badRes.status).toBe(400);

    // 2. Create exam with VERY_STRICT preset, manual budget = 3, LIP_AND_AUDIO, liveGuidanceEnabled = false
    const goodRes = await request(app)
      .post('/api/exams')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        title: `Custom Strict Settings ${Date.now()}`,
        description: 'Testing per-exam strict proctoring settings and accommodations.',
        durationMinutes: 30,
        minTrustScore: 50,
        strictBehaviorEnabled: true,
        strictnessPreset: 'VERY_STRICT',
        behaviorWarningBudget: 3,
        lipMovementMode: 'LIP_AND_AUDIO',
        liveGuidanceEnabled: false,
        startWindow: new Date(Date.now() - 3600000).toISOString(),
        endWindow: new Date(Date.now() + 86400000).toISOString(),
        isPublished: true,
        questions: buildQuestions(5),
      });
    expect(goodRes.status).toBe(201);
    const examId = goodRes.body.data.id as number;
    createdExamIds.push(examId);

    // 3. Grant ADVISORY_ONLY accommodation to a student
    const accStudent = await createTestStudent();
    const accRes = await request(app)
      .post(`/api/exams/${examId}/accommodations`)
      .set('Authorization', `Bearer ${proctorToken}`)
      .send({
        studentId: accStudent.id,
        mode: 'ADVISORY_ONLY',
        reason: 'Medical vocal/movement accommodation',
      });
    expect(accRes.status).toBe(201);

    // 4. Start session for accommodated student -> receives preset thresholds + null budget + ADVISORY_ONLY
    const startRes = await request(app)
      .post('/api/sessions/start')
      .set('Authorization', `Bearer ${accStudent.token}`)
      .send({ examId });
    expect(startRes.status).toBe(201);
    const accSessionId = startRes.body.data.id as number;
    createdSessionIds.push(accSessionId);

    expect(startRes.body.data.accommodation_mode).toBe('ADVISORY_ONLY');
    expect(startRes.body.data.max_behavior_warnings).toBeNull();
    expect(startRes.body.data.behavior_thresholds.yawDeg).toBe(12);
    expect(startRes.body.data.lip_movement_mode).toBe('LIP_AND_AUDIO');
    expect(Boolean(startRes.body.data.live_guidance_enabled)).toBe(false);

    // 5. Send 4 distinct behavior violations -> logged for proctor, 0 warnings, 100 trust score, IN_PROGRESS
    const accCodes = ['HEAD_TURN_LEFT', 'HEAD_TURN_RIGHT', 'HEAD_LOOK_UP', 'LIP_MOVEMENT'];
    for (let i = 0; i < accCodes.length; i++) {
      clearViolationDebounceCache();
      const vRes = await request(app)
        .post(`/api/sessions/${accSessionId}/violation`)
        .set('Authorization', `Bearer ${accStudent.token}`)
        .send({ code: accCodes[i], idempotencyKey: `acc-v-${i}-${Date.now()}` });
      expect(vRes.status).toBe(201);
      expect(vRes.body.data.advisoryOnly).toBe(true);
      expect(vRes.body.data.trustScore).toBe(100);
      expect(vRes.body.data.status).toBe('IN_PROGRESS');
      expect(vRes.body.data.warning ?? null).toBeNull();
    }

    // 6. Scorecard reflects accommodation mode & reason
    const scRes = await request(app)
      .get(`/api/sessions/${accSessionId}/scorecard`)
      .set('Authorization', `Bearer ${proctorToken}`);
    expect(scRes.status).toBe(200);
    expect(scRes.body.data.integrity.accommodationMode).toBe('ADVISORY_ONLY');
    expect(scRes.body.data.integrity.accommodationReason).toBe('Medical vocal/movement accommodation');
  });
});
