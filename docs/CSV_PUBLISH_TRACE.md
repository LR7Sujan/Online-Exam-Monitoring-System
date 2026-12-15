# CSV & Publish Data-Flow Trace

## 1. Repository State
- **Branch**: `main`
- **Working tree**: clean (`git status --short` returned empty before trace; no source files modified during this trace).

## 2. Codebase Symbol & Line-Number Inventory

### Client (`client/src/components/admin/ExamWizardModal.tsx` & `client/src/pages/AdminDashboardPage.tsx`)
- `AdminDashboardPage.tsx:23`, `:796`: Imports and mounts `<ExamWizardModal />`.
- `ExamWizardModal.tsx:28`: `interface ExamWizardModalProps`
- `ExamWizardModal.tsx:72-99`: `normalizeHeader(raw)` — maps CSV header variants (`questiontext` → `question_text`, `A`/`B`/`C`/`D` → `option_a..d`, `Answer 1` / `answer1` → `correct_option`, `marks`).
- `ExamWizardModal.tsx:102-159`: `parseCsvRecords(text, delimiter)` — RFC 4180 quote-aware CSV tokenizer.
- `ExamWizardModal.tsx:162-310`: `parseCsvString(rawText, existingQuestions)` — strips UTF-8 BOM, detects `,` vs `;`, maps headers, validates options/correct answer/marks/duplicates.
- `ExamWizardModal.tsx:313-318`: `export function ExamWizardModal(...)`
- `ExamWizardModal.tsx:346`: `const [questions, setQuestions] = useState<QuestionDraft[]>([]);`
- `ExamWizardModal.tsx:351`: `const [parsedRows, setParsedRows] = useState<ParsedCsvQuestion[]>([]);`
- `ExamWizardModal.tsx:471-481`: `getStep3Errors()` — checks `if (questions.length === 0)` and sets ``errs.questions = `Curated Questions: ${questions.length} staged. Add at least 1` ``.
- `ExamWizardModal.tsx:534-579`: `saveExamMutation` — builds `payload.questions` when `questions.length > 0` and sends `POST /exams` or `PATCH /exams/:id`.
- `ExamWizardModal.tsx:647-664`: `processCsvText(raw)` — calls `parseCsvString(raw, questions)` and writes `setParsedRows(result.rows)`.
- `ExamWizardModal.tsx:666-688`: `handleParseCsv()` — reads `csvText` or `csvFile` via `FileReader` and calls `processCsvText(...)`.
- `ExamWizardModal.tsx:726-751`: `handleImportValidRows()` — filters `parsedRows.filter((r) => r.isValid)`, appends them to `questions` via `setQuestions(...)`, shows toast, and clears `parsedRows` / `csvMode`.
- `ExamWizardModal.tsx:781-868`: `handlePublishClick()` — runs `getStep1Errors()`, `getStep2Errors()`, `getStep3Errors()`, opens `"Before you can publish"` modal (`line 1847-1858`) if `groups.length > 0`, otherwise calls `saveExamMutation.mutate({ isPublished: true })`.
- `ExamWizardModal.tsx:1404`: `<span>Curated Questions ({questions.length} Staged)</span>`
- `ExamWizardModal.tsx:1532`, `:1599`: `"Preview & Validate CSV"` buttons calling `handleParseCsv`.
- `ExamWizardModal.tsx:1657`: `"Import N Valid Rows"` button calling `handleImportValidRows`.

### Server (`server/src/routes/exams.routes.ts`)
- `exams.routes.ts:90-173`: `createExamSchema` — `questions: z.array(questionInputSchema).optional()`; `superRefine` enforces `if (data.isPublished && (!data.questions || data.questions.length === 0))` → `'At least 1 question is required to publish an exam'`.
- `exams.routes.ts:175-190`: `updateExamSchema`
- `exams.routes.ts:761-842`: `POST /api/exams` — inserts row into `Exams` and loops `body.questions` inserting into `Questions` (`exam_id, question_text, option_a..d, correct_option, marks, order_index`).
- `exams.routes.ts:844`, `:1180`, `:1188`: `handleUpdateExam` (`PATCH /api/exams/:examId`).

## 3. Staged-Count Variable vs. Publish Validation Variable
- **UI staged count (`"N Staged"`)**: reads `questions.length` (`ExamWizardModal.tsx:1404`).
- **Publish validation (`getStep3Errors`)**: reads `questions.length === 0` (`ExamWizardModal.tsx:473`).
- **Same collection?** **Yes**, both read the exact same `questions` state array (`ExamWizardModal.tsx:346`).

## 4. Data-Flow Diagram & Runtime Trace Evidence

```
CSV Textarea / File
   │
   ▼  handleParseCsv() → processCsvText() → parseCsvString()
parsedRows (preview state, ExamWizardModal.tsx:351)   <── Questions sit here until Import is clicked!
   │
   │  [Hop where 0 Staged occurs if user clicks Publish before Import]
   ▼  handleImportValidRows() ("Import N Valid Rows", line 726)
questions (staged state, ExamWizardModal.tsx:346)
   │
   ├──► UI Header: "Curated Questions (N Staged)" (line 1404)
   ├──► Publish Validation: getStep3Errors() (line 471)
   ▼  handlePublishClick() → saveExamMutation (line 534)
POST /api/exams { ..., questions: [...] }
   │
   ▼  server/src/routes/exams.routes.ts:761
MySQL Exams + Questions tables
```

### Runtime Evidence (`trace_csv_publish.mjs` on TEST env `:5174` / `:4001`)
1. **REPRODUCTION CSV (Paste)**:
   - `Hop 2 (Preview summary)`: `3 valid, 0 invalid, 0 duplicates found`
   - `Hop 3 (Staged before Import click)`: `Curated Questions (0 Staged)`
   - `Hop 4 (Staged after Import click)`: `Curated Questions (3 Staged)`
   - `Hop 5 (API payload questions count)`: `3`, `marks: [ 1, 1, 1 ]`, `correct: [ 'B', 'C', 'C' ]`
   - `Hop 6 (DB status & persisted questions)`: `201`, `count: 3`, `correct_option: [ 'B', 'C', 'C' ]`, `marks: [ '1.00', '1.00', '1.00' ]`
2. **REPRODUCTION CSV (File Upload)**:
   - `Hop 2 (Upload Preview summary)`: `3 valid, 0 invalid, 0 duplicates found`
   - `Hop 4 (Upload Staged after Import)`: `Curated Questions (3 Staged)`
   - `Hop 6 (Upload DB status & persisted)`: `201`, `count: 3`
3. **Documented Header CSV (`question_text,option_a,option_b,option_c,option_d,correct_option,marks`)**:
   - `Hop 2`: `3 valid, 0 invalid, 0 duplicates found`
   - `Hop 6`: `201`, `count: 3`
4. **Manual Question**:
   - `Hop 4`: `Curated Questions (1 Staged)`
   - `Hop 6`: `201`, `count: 1`

## 5. Suspected Causes Evaluation (True / False with Evidence)
- **a) Unsupported CSV headers (`questiontext, A, B, C, D, "Answer 1"`)**: **False on current `main`**, **True historically** prior to adding `'answer1'` to `normalizeHeader` (`ExamWizardModal.tsx:85`). Currently `questiontext` → `question_text`, `A`..`D` → `option_a`..`option_d`, `Answer 1` → `correct_option`.
- **b) Wrong answer mapping (`"B"` not mapping)**: **False**. `rawCorrect` uppercases `"B"`/`"C"` and validates against `['A', 'B', 'C', 'D']` (`ExamWizardModal.tsx:235-256`).
- **c) Missing or unreachable import handler**: **False**. `handleImportValidRows` (`line 726`) is wired to `"Import N Valid Rows"` (`line 1657`). However, it is a **second click** after `"Preview & Validate CSV"` (`line 1532`).
- **d) Wrong React state updates or stale closures**: **False**. `setQuestions((prev) => [...prev, ...])` (`line 730`) updates `questions` cleanly and `getStep3Errors` reads the fresh `questions` state on render/click.
- **e) Asynchronous race conditions between parse, stage, and validate**: **False**. Paste parsing (`processCsvText`) and staging (`handleImportValidRows`) are synchronous; file upload uses `FileReader.onload` before populating `parsedRows`.
- **f) Separate preview and staged collections where only preview is filled**: **True (at Hop 3)**. `parsedRows` (`line 351`) and `questions` (`line 346`) are separate states. Clicking `"Preview & Validate CSV"` (previously `"Parse & Stage Questions"`) fills `parsedRows` while `questions` remains `[]` (`0 Staged`) until `"Import N Valid Rows"` is clicked.
- **g) Wizard step unmounting/remounting resetting local state**: **False**. `questions` lives in `ExamWizardModal` (`line 346`), above the `{currentStep === 3 && ...}` conditional (`line 1396`), so switching steps `1 ↔ 2 ↔ 3` preserves `questions`.
- **h) Incorrect question-source mode (manual vs CSV) making validation read the wrong list**: **False**. Both manual `handleAddQuestion` (`line 577`) and `handleImportValidRows` (`line 726`) append to the same `questions` array, and `getStep3Errors` reads `questions.length`.
- **i) Publish validation reading saved exam / old draft instead of wizard state**: **False**. `getStep3Errors` reads `questions.length` (`line 473`), not `editingExam`.
- **j) Questions missing from API payload**: **False** once staged (`Hop 5` confirmed `payload.questions.length === 3`).
- **k) Server rejecting or dropping them**: **False** (`Hop 6` confirmed `201` and `3` rows persisted in `Questions` with `B, C, C` and `1.00`).

## 6. Documented Header vs. Reproduction CSV vs. Manual Question
All three paths — Reproduction CSV (paste & file upload), Documented Header CSV (`question_text,option_a,...,marks`), and Manual Question — parsed, staged, published (`201`), and persisted in MySQL `Questions` on current `main` **once `"Import N Valid Rows"` was clicked**.

## 7. Why Earlier Symptoms Occurred & Cause Ranking
1. **Rank 1 — Two-step Preview vs. Stage split (`parsedRows` vs. `questions`, Cause `f`)**: Historically the parse button was labeled `"Parse & Stage Questions"`, leading users to expect questions to be staged immediately; instead they sat in `parsedRows` while `questions` stayed `0 Staged`, causing `"Before you can publish"` to block publishing.
2. **Rank 2 — `"Answer 1"` header normalization gap (Cause `a`, now fixed on `main`)**: Before `'answer1'` was added to `normalizeHeader`, `Answer 1` did not normalize to `correct_option`, relying on positional fallback index `5`.

**Conclusion**: No source code was modified in this phase. On current `main`, the only remaining friction point is Hop 3 (`parsedRows` preview requires clicking `"Import N Valid Rows"` before `questions` is populated).
