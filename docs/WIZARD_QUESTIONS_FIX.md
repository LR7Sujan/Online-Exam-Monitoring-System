# Exam Wizard Question Staging & CSV Import Fix

## Root Cause
In `client/src/components/admin/ExamWizardModal.tsx`:
1. **Misleading two-step CSV action (`"Parse & Stage Questions"`)**: The button labeled `"Parse & Stage Questions"` only called `handleParseCsv` → `processCsvText`, which populated the preview state (`parsedRows`) without adding anything to `questions`. Users who clicked it and then clicked `"Publish & Finalize Assessment"` still had `0` staged questions and hit `"Before you can publish"`.
2. **Silent preview dismissal**: Closing the CSV panel or preview (`Cancel`, `Cancel / Re-upload`, or `Back to Manual Form`) discarded `parsedRows` without notifying the user that nothing had been staged.
3. **CSV parser & preview gaps**:
   - `parseCsvString` did not map numeric `correct_option` values (`1`–`4` → `A`–`D`), did not detect duplicate questions, and silently coerced invalid non-numeric `marks` (such as `"abc"`) to `1` instead of flagging a row error.
   - `processCsvText` cleared `parsedRows` whenever `validCount === 0`, hiding row-level error reasons when all rows in a CSV were invalid.
   - `handleImportValidRows` did not show a confirmation toast after staging rows.
4. **Draft/edit hydration & publish validation**:
   - Opening an existing exam/draft (`editingExam?.id`) initialized `questions` to `[]` without loading its existing questions from `GET /api/exams/:examId`.
   - `getStep3Errors` reported a generic string without the staged count, and `jumpToField` did not exit `csvMode` before focusing `#exam-wizard-new-qtext`.

## Diagnostic Evidence (Test Env `:5174` / `:4001`)
Before the fix, reproducing in Playwright (`diagnose_wizard.mjs`) showed:
- `1) After clicking "Parse & Stage Questions": Curated Questions (0 Staged)`
- `2) Publish modal visible after "Parse & Stage Questions": true msg: Curated Questions:At least 1 question is required to publish an assessment`
- `3) After clicking "Import 2 Valid Rows": Curated Questions (2 Staged)`
- `4) After step switching: Curated Questions (2 Staged)`
- `5) API requests captured`: no `POST /api/exams` was sent when `questions.length === 0` because client publish validation blocked it.

## Fix Summary
- **Single source of truth & draft hydration** (`client/src/components/admin/ExamWizardModal.tsx`):
  - `questions` state remains lifted at the `ExamWizardModal` level across all step transitions (`1 ↔ 2 ↔ 3`) and is hydrated from `GET /api/exams/:examId` when `editingExam?.id` is opened.
- **CSV parsing & preview** (`parseCsvString`, `processCsvText`, `handleImportValidRows`, `handleCloseCsvPreview`):
  - Renamed `"Parse & Stage Questions"` to `"Preview & Validate CSV"`.
  - Added `1`–`4` → `A`–`D` mapping for `correct_option`, blank `marks` defaulting to `1` (while rejecting non-integer or `<= 0` values), and duplicate question detection (within the CSV and against already-staged `questions`).
  - Summary strip reports `valid`, `invalid`, and `duplicate` counts, and row-level errors remain visible even when `validCount === 0`.
  - Importing valid rows shows `toast.success("<N> question(s) staged")`, updates `Curated Questions (N Staged)`, and closes CSV mode.
  - Closing the preview without importing shows both an inline banner and a toast (`"Preview closed without importing — nothing was staged."`).
- **Publish validation & focus**:
  - `getStep3Errors` now reports `"Curated Questions: 0 staged. Add at least 1"`.
  - `jumpToField` exits `csvMode` when jumping to `#exam-wizard-new-qtext` so `"Fix field"` and `"Fix First Issue"` always focus the question prompt input.
  - Server validation (`400` on publishing with 0 questions) was left unchanged.

## Verification
- `npm --prefix client run typecheck` (`tsc --noEmit`): **0 errors**
- `npm --prefix client run lint`: **0 errors** (2 pre-existing fast-refresh warnings in `NumberField.tsx` and `Skeleton.tsx`)
- `npm --prefix client run build`: **succeeded** (`vite build`, 2855 modules)
- `npx --prefix client playwright test --config client/playwright.config.ts client/e2e/wizardQuestions.spec.ts --reporter=list`: **5 passed (36.9s)**:
  1. Manual add survives step switching and publishes with 1 question (`POST /api/exams` → `201`)
  2. Example CSV import stages rows, shows `"2 questions staged"` toast, publishes (`201`), dark & light `1440px` screenshots captured
  3. Mixed valid/invalid/duplicate CSV with UTF-8 BOM, CRLF, `;` delimiter, `1–4` options, and blank `marks`
  4. Closing preview without importing stages nothing and informs user
  5. Publishing with 0 questions shows `"Curated Questions: 0 staged. Add at least 1"` and `"Fix First Issue"` jumps to step 3 and focuses `#exam-wizard-new-qtext`

## Screenshots
- [wizard-staged-dark.png](file:///d:/Online-Exam-Monitoring-System-main/docs/wizard-fix/wizard-staged-dark.png)
- [wizard-staged-light.png](file:///d:/Online-Exam-Monitoring-System-main/docs/wizard-fix/wizard-staged-light.png)
- [wizard-publish-dark.png](file:///d:/Online-Exam-Monitoring-System-main/docs/wizard-fix/wizard-publish-dark.png)
- [wizard-publish-light.png](file:///d:/Online-Exam-Monitoring-System-main/docs/wizard-fix/wizard-publish-light.png)
