# Login 500 Diagnosis

**Branch**: `fix/login-500`  
**Date**: 2026-12-11  
**Target**: `http://localhost:5173` → `POST /api/auth/login`

---

## 1. Browser / Proxy Reproduction Evidence
- **When `MySQL84` was stopped / API port `:4000` was not yet listening** (during `waitForDatabase` or when the API process was down):
  - **URL**: `http://localhost:5173/api/auth/login`
  - **Method**: `POST`
  - **Status**: `500 Internal Server Error` (returned by Vite `/api` proxy in `client/vite.config.ts` on `ECONNREFUSED`)
  - **Response Body**: *(empty)*
  - **UI Behavior**: `client/src/lib/api.ts` saw `rawStatus = 500` with no JSON `error.code`, and `client/src/pages/LoginPage.tsx:259` mapped `status >= 500` to `"An unexpected server error occurred. Please try again."`.
- **When `MySQL84` was stopped and `:4000` was listening (after the 60s wait)**:
  - **Status**: `503` (empty body on `POST /api/auth/login` or `DB_UNAVAILABLE` JSON on `/api/health`).
- **When `MySQL84` was running and `:4000` was listening**:
  - `POST http://localhost:5173/api/auth/login` returned **`200 OK`** (`Content-Type: application/json; charset=utf-8`) for `admin@proctoriq.io` (`657` bytes), `proctor@proctoriq.io` (`672` bytes), and `student@proctoriq.io` (`654` bytes), and **`401`** for an invalid password.

---

## 2. Server-Side Log & Stack Trace
- When `MySQL84` was stopped at startup, `npm --prefix server run dev` logged:
  ```text
  [ProctorIQ] MySQL not reachable at 127.0.0.1:3306. Start the MySQL service (services.msc > MySQL80) or check .env
  ```
- During the `waitForDatabase({ maxWaitMs: 60000 })` window before `httpServer.listen(4000)`, no server socket was bound on `:4000`, causing Vite's dev proxy to return HTTP `500` with an empty body.
- Once `MySQL84` was started, no server-side errors or stack traces occurred on login.

---

## 3. Database, MySQL Version & Migrations Check (Read-Only on `proctoriq`)
- **Connected Database**: `proctoriq`
- **MySQL Version**: `8.4.9` (`Triggers: 7, Procedures: 6`)
- **Applied Migrations (`schema_migrations`) vs `/db/migrations/*.sql`**:
  - **20 / 20 applied**, **0 pending**:
    `001_init.sql` through `020_snapshot_status.sql` are all present in `schema_migrations`.

---

## 4. Environment Variables Check (`.env`, Names Only)
| Variable | Status | Notes |
|---|---|---|
| `JWT_SECRET` | `SET` (len=64) | Valid |
| `JWT_EXPIRES_IN` | `SET` (len=2) | Valid |
| `OTP_PEPPER` | `SET` (len=64) | Valid |
| `DB_HOST` | `SET` (len=9) | Valid |
| `DB_PORT` | `SET` (len=4) | Valid |
| `DB_USER` | `SET` (len=4) | Valid |
| `DB_PASSWORD` | `SET` (len=4) | Valid |
| `DB_NAME` | `SET` (len=9) | Valid |
| `CLIENT_ORIGIN` | `SET` (len=21) | Valid |
| `MAIL_FROM` | `SET` (len=42) | Valid |
| `SMTP_HOST` / `SMTP_USER` / `SMTP_PASS` | `SET` | Valid |
| `MAIL_HOST` / `MAIL_PORT` / `MAIL_USER` / `MAIL_PASS` | `MISSING` | Mail defaults to `console` mode (`MAIL_PROVIDER=console`) |

---

## 5. `bcrypt` & Admin Row Verification
- **`bcrypt` check**: `bcrypt.hash` + `bcrypt.compare` returned `true`.
- **Admin row (`Users`)**: `id=1, email='admin@proctoriq.io', role='ADMIN', is_active=1`, `password_hash` prefix `$2b$`, length `60` (valid bcrypt hash; hash not printed).

---

## 6. Login Query & Auth Middleware Check
- `POST /api/auth/login` (`server/src/routes/auth.routes.ts:133-139`) selects `id, full_name, email, password_hash, role, is_active` from `Users`.
- `SHOW COLUMNS FROM Users` confirmed all 9 columns exist (`id`, `full_name`, `email`, `password_hash`, `role`, `is_active`, `created_at`, `updated_at`, `password_changed_at`). No missing columns or tables.

---

## 7. Single Root Cause
**Root Cause**: When the API backend is unreachable on port `4000` (for example, while `waitForDatabase` blocks for up to 60s before `httpServer.listen(4000)` when `MySQL84` is stopped, or if the API process failed/exited), Vite's `/api` proxy returns HTTP **`500` with an empty body**. `client/src/lib/api.ts` treated that empty-body `500` as a server `500`, and `LoginPage.tsx` displayed `"An unexpected server error occurred. Please try again."` instead of reporting that the authentication server was unavailable, while the server also lacked a startup env/migration gate and request-scoped error IDs for real internal errors.
