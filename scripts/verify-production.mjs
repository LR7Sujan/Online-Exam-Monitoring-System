import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT_DIR = path.resolve(__dirname, '..');
const REPORT_PATH = path.join(ROOT_DIR, 'docs', 'deployment-verification.md');

const REQUIRED_ENV = [
  'VERCEL_URL_APP',
  'API_URL',
  'ADMIN_EMAIL',
  'ADMIN_PASSWORD',
  'STUDENT_EMAIL',
  'STUDENT_PASSWORD',
  'OTP_TEST_EMAIL',
];

const missing = REQUIRED_ENV.filter((k) => !process.env[k] || !process.env[k].trim());
if (missing.length > 0) {
  console.error(`[verify-production] Missing required environment variables: ${missing.join(', ')}`);
  console.error('Set them in your interactive PowerShell session before running this script.');
  process.exit(1);
}

const VERCEL_URL = process.env.VERCEL_URL_APP.replace(/\/+$/, '');
const API_URL = process.env.API_URL.replace(/\/+$/, '');
const ADMIN_EMAIL = process.env.ADMIN_EMAIL.trim();
const ADMIN_PASSWORD = process.env.ADMIN_PASSWORD;
const STUDENT_EMAIL = process.env.STUDENT_EMAIL.trim();
const STUDENT_PASSWORD = process.env.STUDENT_PASSWORD;
const OTP_TEST_EMAIL = process.env.OTP_TEST_EMAIL.trim();

/** @type {Array<{ stage: string; check: string; status: 'PASS' | 'FAIL' | 'BLOCKED'; evidence: string }>} */
const results = [];

function record(stage, check, status, evidence) {
  results.push({ stage, check, status, evidence });
  const icon = status === 'PASS' ? '[PASS]' : status === 'FAIL' ? '[FAIL]' : '[BLOCKED]';
  console.log(`${icon} ${stage} — ${check}: ${evidence}`);
}

async function safeFetch(url, options = {}) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 20000);
  try {
    return await fetch(url, { ...options, signal: controller.signal });
  } finally {
    clearTimeout(timer);
  }
}

async function jsonBody(res) {
  const text = await res.text();
  try {
    return { text, json: JSON.parse(text) };
  } catch {
    return { text, json: null };
  }
}

// ---------------------------------------------------------------------------
// Stage 1: Vercel Frontend Availability
// ---------------------------------------------------------------------------
try {
  const res = await safeFetch(VERCEL_URL);
  const html = await res.text();
  if (res.ok && /<div id="root"/i.test(html)) {
    record('1. Vercel Frontend', 'Landing page HTTP 200 & SPA root', 'PASS', `HTTP ${res.status}, root mount present`);
  } else {
    record('1. Vercel Frontend', 'Landing page HTTP 200 & SPA root', 'FAIL', `HTTP ${res.status}`);
  }

  const deepRes = await safeFetch(`${VERCEL_URL}/admin/exams`);
  const deepHtml = await deepRes.text();
  if (deepRes.ok && /<div id="root"/i.test(deepHtml)) {
    record('1. Vercel Frontend', 'SPA deep-link rewrite (/admin/exams)', 'PASS', `HTTP ${deepRes.status}`);
  } else {
    record('1. Vercel Frontend', 'SPA deep-link rewrite (/admin/exams)', 'FAIL', `HTTP ${deepRes.status}`);
  }

  const scriptMatches = [...html.matchAll(/src="([^"]+\.js)"/g)].map((m) => m[1]);
  let leaked = false;
  for (const src of scriptMatches.slice(0, 5)) {
    const jsUrl = src.startsWith('http') ? src : `${VERCEL_URL}${src.startsWith('/') ? '' : '/'}${src}`;
    const jsRes = await safeFetch(jsUrl);
    if (jsRes.ok) {
      const jsText = await jsRes.text();
      if (
        jsText.includes('dev-proctoriq-jwt-secret') ||
        jsText.includes('http://localhost:4000') ||
        jsText.includes('http://localhost:4001')
      ) {
        leaked = true;
      }
    }
  }
  record(
    '1. Vercel Frontend',
    'No dev secrets or localhost API URLs in bundle',
    leaked ? 'FAIL' : 'PASS',
    leaked ? 'Found localhost or dev secret string in JS bundle' : `Checked ${Math.min(scriptMatches.length, 5)} JS chunk(s)`
  );
} catch (err) {
  record('1. Vercel Frontend', 'Frontend availability', 'FAIL', err instanceof Error ? err.message : String(err));
}

// ---------------------------------------------------------------------------
// Stage 2: Railway API Health, DB Connectivity & CORS
// ---------------------------------------------------------------------------
try {
  const healthRes = await safeFetch(`${API_URL}/api/health`);
  const { json } = await jsonBody(healthRes);
  if (healthRes.ok && json?.success && json?.data?.db === 'up') {
    record(
      '2. Railway API & DB',
      'GET /api/health',
      'PASS',
      `HTTP ${healthRes.status}, db=${json.data.db}, realtime=${json.data.realtime}, mail=${json.data.mail}`
    );
  } else {
    record('2. Railway API & DB', 'GET /api/health', 'FAIL', `HTTP ${healthRes.status}, db=${json?.data?.db ?? 'unknown'}`);
  }

  const allowedCorsRes = await safeFetch(`${API_URL}/api/health`, {
    headers: { Origin: VERCEL_URL },
  });
  const allowedOrigin = allowedCorsRes.headers.get('access-control-allow-origin');
  record(
    '2. Railway API & DB',
    'CORS allows Vercel origin',
    allowedOrigin === VERCEL_URL ? 'PASS' : 'FAIL',
    `Access-Control-Allow-Origin=${allowedOrigin ?? 'none'}`
  );

  const blockedCorsRes = await safeFetch(`${API_URL}/api/health`, {
    headers: { Origin: 'https://untrusted-origin.example.com' },
  });
  const blockedOrigin = blockedCorsRes.headers.get('access-control-allow-origin');
  record(
    '2. Railway API & DB',
    'CORS blocks untrusted origin',
    blockedOrigin !== 'https://untrusted-origin.example.com' ? 'PASS' : 'FAIL',
    `Access-Control-Allow-Origin=${blockedOrigin ?? 'none'}`
  );
} catch (err) {
  record('2. Railway API & DB', 'API health & CORS', 'FAIL', err instanceof Error ? err.message : String(err));
}

// ---------------------------------------------------------------------------
// Stage 3: Admin & Student Auth and RBAC
// ---------------------------------------------------------------------------
let adminToken = null;
let studentToken = null;

try {
  const adminLoginRes = await safeFetch(`${API_URL}/api/auth/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email: ADMIN_EMAIL, password: ADMIN_PASSWORD }),
  });
  const { json: adminJson } = await jsonBody(adminLoginRes);
  if (adminLoginRes.ok && adminJson?.data?.token && adminJson?.data?.user?.role === 'ADMIN') {
    adminToken = adminJson.data.token;
    record('3. Auth & RBAC', 'Admin login', 'PASS', `HTTP ${adminLoginRes.status}, role=ADMIN`);
  } else {
    record('3. Auth & RBAC', 'Admin login', 'FAIL', `HTTP ${adminLoginRes.status}`);
  }

  const studentLoginRes = await safeFetch(`${API_URL}/api/auth/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email: STUDENT_EMAIL, password: STUDENT_PASSWORD }),
  });
  const { json: studentJson } = await jsonBody(studentLoginRes);
  if (studentLoginRes.ok && studentJson?.data?.token && studentJson?.data?.user?.role === 'STUDENT') {
    studentToken = studentJson.data.token;
    record('3. Auth & RBAC', 'Student login', 'PASS', `HTTP ${studentLoginRes.status}, role=STUDENT`);
  } else {
    record('3. Auth & RBAC', 'Student login', 'FAIL', `HTTP ${studentLoginRes.status}`);
  }

  const unauthRes = await safeFetch(`${API_URL}/api/admin/users`);
  record('3. Auth & RBAC', 'Unauthenticated admin route rejected', unauthRes.status === 401 ? 'PASS' : 'FAIL', `HTTP ${unauthRes.status}`);

  if (studentToken) {
    const rbacRes = await safeFetch(`${API_URL}/api/admin/users`, {
      headers: { Authorization: `Bearer ${studentToken}` },
    });
    record('3. Auth & RBAC', 'Student blocked from admin route', rbacRes.status === 403 ? 'PASS' : 'FAIL', `HTTP ${rbacRes.status}`);
  } else {
    record('3. Auth & RBAC', 'Student blocked from admin route', 'BLOCKED', 'Student login did not succeed');
  }

  const demoRes = await safeFetch(`${API_URL}/api/auth/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email: 'admin@proctoriq.io', password: ['ProctorIQ', '#2026'].join('') }),
  });
  record('3. Auth & RBAC', 'Default demo password disabled in production', demoRes.status === 401 ? 'PASS' : 'FAIL', `HTTP ${demoRes.status}`);
} catch (err) {
  record('3. Auth & RBAC', 'Authentication & RBAC', 'FAIL', err instanceof Error ? err.message : String(err));
}

// ---------------------------------------------------------------------------
// Stage 4 & 7: Exam Creation, Student Workflow, & Synthetic Recording Storage
// ---------------------------------------------------------------------------
let tempExamId = null;
let tempSessionId = null;
let tempRecordingId = null;

if (adminToken && studentToken) {
  try {
    const createRes = await safeFetch(`${API_URL}/api/exams`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${adminToken}`,
      },
      body: JSON.stringify({
        title: `[VERIFY] Deployment Smoke Check ${new Date().toISOString()}`,
        description: 'Automated synthetic verification exam (safe to archive/unpublish).',
        durationMinutes: 15,
        minTrustScore: 50,
        recordVideo: false,
        recordAudio: false,
        questions: [
          {
            questionText: 'Verification check: 2 + 2 = ?',
            optionA: '3',
            optionB: '4',
            optionC: '5',
            optionD: '6',
            correctOption: 'B',
            marks: 1,
          },
        ],
      }),
    });
    const { json: createJson } = await jsonBody(createRes);
    tempExamId = createJson?.data?.id ?? createJson?.data?.exam?.id ?? null;

    if (createRes.ok && tempExamId) {
      record('4. Exam Workflow', 'Admin creates temporary verification exam', 'PASS', `HTTP ${createRes.status}, examId=${tempExamId}`);
    } else {
      record('4. Exam Workflow', 'Admin creates temporary verification exam', 'FAIL', `HTTP ${createRes.status}`);
    }

    if (tempExamId) {
      const pubRes = await safeFetch(`${API_URL}/api/exams/${tempExamId}/publish`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${adminToken}` },
      });
      record('4. Exam Workflow', 'Admin publishes temporary exam', pubRes.ok ? 'PASS' : 'FAIL', `HTTP ${pubRes.status}`);

      const startRes = await safeFetch(`${API_URL}/api/sessions/start`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${studentToken}`,
        },
        body: JSON.stringify({ examId: tempExamId, deviceFingerprint: 'verify-production-script' }),
      });
      const { json: startJson } = await jsonBody(startRes);
      tempSessionId = startJson?.data?.session?.id ?? startJson?.data?.id ?? null;
      const questions = startJson?.data?.questions ?? [];

      if (startRes.ok && tempSessionId) {
        record('4. Exam Workflow', 'Student starts exam session', 'PASS', `HTTP ${startRes.status}, sessionId=${tempSessionId}`);
      } else {
        record('4. Exam Workflow', 'Student starts exam session', 'FAIL', `HTTP ${startRes.status}`);
      }

      if (tempSessionId && questions.length > 0) {
        const qId = questions[0].id;
        const ansRes = await safeFetch(`${API_URL}/api/sessions/${tempSessionId}/answer`, {
          method: 'PUT',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${studentToken}`,
          },
          body: JSON.stringify({ questionId: qId, selectedOption: 'B' }),
        });
        record('4. Exam Workflow', 'Student saves answer', ansRes.ok ? 'PASS' : 'FAIL', `HTTP ${ansRes.status}`);
      }

      // Stage 7 synthetic recording upload while session is active
      if (tempSessionId) {
        const syntheticWebm = Buffer.from([0x1a, 0x45, 0xdf, 0xa3, 0x9f, 0x42, 0x86, 0x81, 0x01]);
        const upRes = await safeFetch(`${API_URL}/api/sessions/${tempSessionId}/recording/upload?durationMs=1000`, {
          method: 'POST',
          headers: {
            'Content-Type': 'video/webm',
            Authorization: `Bearer ${studentToken}`,
          },
          body: syntheticWebm,
        });
        const { json: upJson } = await jsonBody(upRes);
        tempRecordingId = upJson?.data?.recordingId ?? null;
        if (upRes.ok && tempRecordingId) {
          record('7. Evidence Storage', 'Synthetic recording upload', 'PASS', `HTTP ${upRes.status}, recordingId=${tempRecordingId}`);
          const streamRes = await safeFetch(`${API_URL}/api/recordings/${tempRecordingId}/stream`, {
            headers: { Authorization: `Bearer ${adminToken}` },
          });
          await streamRes.arrayBuffer();
          record('7. Evidence Storage', 'Admin retrieves synthetic recording', streamRes.ok ? 'PASS' : 'FAIL', `HTTP ${streamRes.status}`);
        } else {
          record('7. Evidence Storage', 'Synthetic recording upload', 'FAIL', `HTTP ${upRes.status}`);
        }
      }

      if (tempSessionId) {
        const subRes = await safeFetch(`${API_URL}/api/sessions/${tempSessionId}/submit`, {
          method: 'POST',
          headers: { Authorization: `Bearer ${studentToken}` },
        });
        record('4. Exam Workflow', 'Student submits exam', subRes.ok ? 'PASS' : 'FAIL', `HTTP ${subRes.status}`);
      }

      // Cleanup: unpublish temporary exam so it is hidden from students
      await safeFetch(`${API_URL}/api/exams/${tempExamId}/unpublish`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${adminToken}` },
      });
    }
  } catch (err) {
    record('4. Exam Workflow', 'End-to-end exam workflow', 'FAIL', err instanceof Error ? err.message : String(err));
  }
} else {
  record('4. Exam Workflow', 'End-to-end exam workflow', 'BLOCKED', 'Admin or student authentication failed');
  record('7. Evidence Storage', 'Synthetic recording upload', 'BLOCKED', 'Admin or student authentication failed');
}

// Unauthenticated private storage check
try {
  const privRes = await safeFetch(`${API_URL}/uploads/nonexistent-check.jpg`);
  record('7. Evidence Storage', 'Unauthenticated /uploads access blocked', privRes.status === 401 ? 'PASS' : 'FAIL', `HTTP ${privRes.status}`);
} catch (err) {
  record('7. Evidence Storage', 'Unauthenticated /uploads access blocked', 'FAIL', err instanceof Error ? err.message : String(err));
}

// ---------------------------------------------------------------------------
// Stage 5: OTP Email Delivery Trigger
// ---------------------------------------------------------------------------
try {
  const otpRes = await safeFetch(`${API_URL}/api/auth/forgot-password`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email: OTP_TEST_EMAIL }),
  });
  record('5. OTP Email', 'POST /api/auth/forgot-password accepted', otpRes.ok ? 'PASS' : 'FAIL', `HTTP ${otpRes.status}`);
  record('5. OTP Email', 'Inbox email arrival confirmation', 'BLOCKED', 'Manual check required: verify 6-digit OTP arrived in OTP_TEST_EMAIL inbox');
} catch (err) {
  record('5. OTP Email', 'OTP request', 'FAIL', err instanceof Error ? err.message : String(err));
}

// ---------------------------------------------------------------------------
// Stage 6: Realtime Monitoring & Polling
// ---------------------------------------------------------------------------
if (adminToken) {
  try {
    const eventsRes = await safeFetch(`${API_URL}/api/events?since=0`, {
      headers: { Authorization: `Bearer ${adminToken}` },
    });
    record('6. Realtime & Polling', 'GET /api/events polling endpoint', eventsRes.ok ? 'PASS' : 'FAIL', `HTTP ${eventsRes.status}`);

    const monitorRes = await safeFetch(`${API_URL}/api/monitor/live`, {
      headers: { Authorization: `Bearer ${adminToken}` },
    });
    record('6. Realtime & Polling', 'GET /api/monitor/live endpoint', monitorRes.ok ? 'PASS' : 'FAIL', `HTTP ${monitorRes.status}`);
  } catch (err) {
    record('6. Realtime & Polling', 'Realtime endpoints', 'FAIL', err instanceof Error ? err.message : String(err));
  }
} else {
  record('6. Realtime & Polling', 'Realtime endpoints', 'BLOCKED', 'Admin authentication failed');
}

// ---------------------------------------------------------------------------
// Stage 8: Production Security & Error Handling
// ---------------------------------------------------------------------------
try {
  const secRes = await safeFetch(`${API_URL}/api/health`);
  const xContent = secRes.headers.get('x-content-type-options');
  const xFrame = secRes.headers.get('x-frame-options');
  record(
    '8. Production Security',
    'Helmet security headers present',
    xContent === 'nosniff' && Boolean(xFrame) ? 'PASS' : 'FAIL',
    `x-content-type-options=${xContent ?? 'none'}, x-frame-options=${xFrame ?? 'none'}`
  );

  const notFoundRes = await safeFetch(`${API_URL}/api/nonexistent-verification-route`);
  const { text: nfText } = await jsonBody(notFoundRes);
  const hasStack = /at\s+\w+\s+\(/.test(nfText);
  record(
    '8. Production Security',
    '404 error handler hides stack traces',
    notFoundRes.status === 404 && !hasStack ? 'PASS' : 'FAIL',
    `HTTP ${notFoundRes.status}, stackTraceExposed=${hasStack}`
  );

  const envLeakRes = await safeFetch(`${VERCEL_URL}/.env`);
  record(
    '8. Production Security',
    '.env not exposed on Vercel frontend',
    envLeakRes.status === 404 || !((await envLeakRes.text()).includes('JWT_SECRET')) ? 'PASS' : 'FAIL',
    `HTTP ${envLeakRes.status}`
  );
} catch (err) {
  record('8. Production Security', 'Security checks', 'FAIL', err instanceof Error ? err.message : String(err));
}

// ---------------------------------------------------------------------------
// Generate docs/deployment-verification.md
// ---------------------------------------------------------------------------
const passCount = results.filter((r) => r.status === 'PASS').length;
const failCount = results.filter((r) => r.status === 'FAIL').length;
const blockedCount = results.filter((r) => r.status === 'BLOCKED').length;

const lines = [
  '# ProctorIQ Live Production Deployment Verification',
  '',
  `- **Run Timestamp (UTC)**: ${new Date().toISOString()}`,
  `- **Summary**: ${passCount} PASS, ${failCount} FAIL, ${blockedCount} BLOCKED`,
  '',
  '| Stage | Check | Status | Evidence |',
  '| --- | --- | --- | --- |',
  ...results.map((r) => `| ${r.stage} | ${r.check} | **${r.status}** | ${r.evidence.replace(/\|/g, '\\|')} |`),
  '',
];

await fs.mkdir(path.dirname(REPORT_PATH), { recursive: true });
await fs.writeFile(REPORT_PATH, lines.join('\n'), 'utf8');
console.log(`\nReport written to ${path.relative(ROOT_DIR, REPORT_PATH)} (${passCount} PASS, ${failCount} FAIL, ${blockedCount} BLOCKED)`);

if (failCount > 0) {
  process.exit(1);
}
