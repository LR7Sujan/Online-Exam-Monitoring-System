# Auth Unavailable Diagnosis (`localhost:5173`)

## Single Root Cause

**The real API server (`localhost:4000`) is not running because its strict startup guard (`server/src/index.ts`) refuses to boot while 2 database migrations (`021_strict_proctoring_warning_budget.sql` and `022_strict_proctoring_settings_and_accommodations.sql`) are pending on the `proctoriq` database.**

Because nothing is listening on port `4000`, Vite's `/api` proxy on `localhost:5173` receives `ECONNREFUSED` and returns HTTP `503 BACKEND_UNAVAILABLE` (`"The authentication server is temporarily unavailable. Please try again."`).

---

## Step-by-Step Evidence

### 1. Failing Browser / Proxy Request (`localhost:5173`)
- **Request**: `POST http://localhost:5173/api/auth/login`
- **Status**: `503 Server Unavailable` (returned by `attachApiProxyErrorHandler` in `client/vite.config.ts` — the browser reached Vite on `5173`, which failed to connect to the backend on `4000`).
- **Response Headers**: `Content-Type`, `Connection: Keep-Alive`, `Transfer-Encoding: chunked`, `Vary`, `Date`
- **Response Body**:
  ```json
  {"success":false,"data":null,"error":{"code":"BACKEND_UNAVAILABLE","message":"The authentication server is temporarily unavailable. Please try again."}}
  ```

### 2. API Process & Client Proxy Configuration
- **Listening Ports (`netstat -ano`)**:
  - `0.0.0.0:3306` (`LISTENING`, PID `6992` — `MySQL84`)
  - `0.0.0.0:5173` (`LISTENING`, PID `20368` — Vite dev client)
  - `4000` (real API) and `4001` (test API): **not listening**
- **Client API Base & Proxy (`client/vite.config.ts`, `client/src/lib/api.ts`)**:
  - `API_BASE`: `import.meta.env.VITE_API_URL ?? '/api'`
  - In non-test mode (`5173`), Vite proxies `/api` and `/uploads` to `http://localhost:4000` (not `4001`).

### 3. MySQL Service & Connectivity
- **Service**: `MySQL84` (`Status: Running`, `StartType: Automatic`).
- **Query Check (`SELECT 1`, `SELECT VERSION()`, `DATABASE()`)** using `.env`:
  - `ok: 1`, `version: '8.4.9'`, `db: 'proctoriq'` — MySQL is up and accepting connections.

### 4. Startup Guard & Environment Variables (Names Only)
- `validateRequiredStartupEnv(process.env, env.NODE_ENV)` returned `{ valid: true, missing: [], invalid: [] }`.
- All required keys in `.env` (`PORT`, `NODE_ENV`, `CLIENT_ORIGIN`, `DB_HOST`, `DB_PORT`, `DB_USER`, `DB_PASSWORD`, `DB_NAME`, `JWT_SECRET`, `JWT_EXPIRES_IN`, `OTP_PEPPER`, `MAIL_*`, etc.) are `<SET>`.

### 5. Database Migrations & Login Query
- **`schema_migrations` vs `/db/migrations`**: `appliedCount: 20`, `totalCount: 22`.
- **Pending Migrations**:
  1. `021_strict_proctoring_warning_budget.sql` (adds `counts_toward_warning_limit` to `Violation_Types`, seeds `HEAD_TURN_*` / `LIP_MOVEMENT`, adds `max_behavior_warnings`, `behavior_warning_count`, `termination_reason` to `Exam_Sessions`, updates `vw_LiveSessions`)
  2. `022_strict_proctoring_settings_and_accommodations.sql` (adds strict proctoring columns to `Exams` and `Exam_Sessions`, creates `Exam_Accommodations`)
- **Login Query (`server/src/routes/auth.routes.ts`)**: `SELECT id, full_name, email, password_hash, role, is_active FROM Users WHERE email = ? LIMIT 1` — `Users` table and all columns exist; login fails only because the API refuses to boot past the pending-migration guard.

### 6. `/api/health` Behavior
- `GET http://localhost:5173/api/health` returns `503 BACKEND_UNAVAILABLE` from the Vite proxy because port `4000` is down.
- `SocketContext.tsx` polls `/api/health` every `15s` when disconnected; `LoginPage.tsx` catches `502/503/504` / `BACKEND_UNAVAILABLE` and displays `"The authentication server is temporarily unavailable. Please try again."`.
