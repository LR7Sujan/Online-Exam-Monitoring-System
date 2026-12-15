import type { AnswerOption } from '../../types/domain';

export interface QuestionDraft {
  id?: string;
  questionText: string;
  optionA: string;
  optionB: string;
  optionC: string;
  optionD: string;
  correctOption: AnswerOption;
  marks: number;
  negativeMarks?: number;
  source?: string;
}

export interface ParsedCsvQuestion {
  rowNumber: number;
  questionText: string;
  optionA: string;
  optionB: string;
  optionC: string;
  optionD: string;
  correctOption: AnswerOption;
  marks: number;
  negativeMarks: number;
  isValid: boolean;
  isDuplicate?: boolean;
  errorReason?: string;
}

export interface ColumnMappingEntry {
  field: string;
  header: string;
}

export interface CsvParseResult {
  rows: ParsedCsvQuestion[];
  validCount: number;
  invalidCount: number;
  duplicateCount: number;
  usedPositionalFallback: boolean;
  delimiter: ',' | ';' | '\t';
  detectedMapping: ColumnMappingEntry[];
  unparseableReason?: string;
}

export const CSV_TEMPLATE_CONTENT = [
  'questiontext,A,B,C,D,Answer 1',
  'What is the capital of Karnataka?,Mysuru,Bengaluru,Mangaluru,Hubballi,B',
  'Which protocol is used to load web pages?,FTP,SMTP,HTTP,SSH,C',
  '"Which numbers come next in the sequence: 2, 4, 8?",10,12,16,20,C',
].join('\n');

export function normalizeHeader(raw: string): string {
  const h = raw.toLowerCase().trim().replace(/[^a-z0-9]/g, '');
  if (
    ['questiontext', 'question', 'questiontxt', 'text', 'prompt', 'qtext', 'questionprompt', 'q'].includes(h)
  ) {
    return 'question_text';
  }
  if (['optiona', 'opta', 'a', 'choicea', 'ansa', '1'].includes(h)) return 'option_a';
  if (['optionb', 'optb', 'b', 'choiceb', 'ansb', '2'].includes(h)) return 'option_b';
  if (['optionc', 'optc', 'c', 'choicec', 'ansc', '3'].includes(h)) return 'option_c';
  if (['optiond', 'optd', 'd', 'choiced', 'ansd', '4'].includes(h)) return 'option_d';
  if (
    [
      'correctoption',
      'correctopt',
      'correct',
      'answer',
      'answer1',
      'ans1',
      'ans',
      'correctanswer',
      'rightanswer',
      'solution',
      'correctoptabcd',
      'correctoptionabcd',
      'key',
    ].includes(h)
  ) {
    return 'correct_option';
  }
  if (['marks', 'mark', 'points', 'point', 'score', 'pts', 'weight'].includes(h)) return 'marks';
  if (['negativemarks', 'penalty', 'negmarks', 'deduction'].includes(h)) return 'negative_marks';
  return h;
}

export function normalizeQuestionKey(q: {
  questionText: string;
  optionA: string;
  optionB: string;
  optionC?: string;
  optionD?: string;
}): string {
  const norm = (v?: string) => {
    const t = (v ?? '').trim().toLowerCase();
    return t === 'n/a' ? '' : t;
  };
  return [
    norm(q.questionText),
    norm(q.optionA),
    norm(q.optionB),
    norm(q.optionC),
    norm(q.optionD),
  ].join('\0');
}

function detectDelimiter(firstLine: string): ',' | ';' | '\t' {
  let commas = 0;
  let semicolons = 0;
  let tabs = 0;
  let inQuotes = false;

  for (let i = 0; i < firstLine.length; i++) {
    const ch = firstLine[i];
    if (ch === '"') {
      if (inQuotes && firstLine[i + 1] === '"') {
        i++;
      } else {
        inQuotes = !inQuotes;
      }
    } else if (!inQuotes) {
      if (ch === ',') commas++;
      else if (ch === ';') semicolons++;
      else if (ch === '\t') tabs++;
    }
  }

  if (tabs > commas && tabs >= semicolons) return '\t';
  if (semicolons > commas) return ';';
  return ',';
}

export function parseCsvRecords(text: string, delimiter: string): string[][] {
  const records: string[][] = [];
  let currentRecord: string[] = [];
  let currentField = '';
  let inQuotes = false;

  for (let i = 0; i < text.length; i++) {
    const char = text[i];
    const nextChar = text[i + 1];

    if (inQuotes) {
      if (char === '"') {
        if (nextChar === '"') {
          currentField += '"';
          i++;
        } else {
          inQuotes = false;
        }
      } else {
        currentField += char;
      }
    } else {
      if (char === '"') {
        inQuotes = true;
      } else if (char === delimiter) {
        currentRecord.push(currentField.trim());
        currentField = '';
      } else if (char === '\r' || char === '\n') {
        if (char === '\r' && nextChar === '\n') {
          i++;
        }
        currentRecord.push(currentField.trim());
        records.push(currentRecord);
        currentRecord = [];
        currentField = '';
      } else {
        currentField += char;
      }
    }
  }

  if (currentField.length > 0 || currentRecord.length > 0) {
    currentRecord.push(currentField.trim());
    records.push(currentRecord);
  }

  return records.filter((rec) => rec.some((cell) => cell.trim().length > 0));
}

function resolveCorrectOption(
  rawAnswer: string,
  optionA: string,
  optionB: string,
  optionC: string,
  optionD: string
): AnswerOption | null {
  const trimmed = rawAnswer.trim();
  if (!trimmed) return null;

  const upper = trimmed.toUpperCase();
  if (upper === 'A' || upper === '1') return 'A';
  if (upper === 'B' || upper === '2') return 'B';
  if (upper === 'C' || upper === '3') return 'C';
  if (upper === 'D' || upper === '4') return 'D';

  const lower = trimmed.toLowerCase();
  if (optionA && optionA.trim().toLowerCase() === lower) return 'A';
  if (optionB && optionB.trim().toLowerCase() === lower) return 'B';
  if (optionC && optionC.trim().toLowerCase() === lower) return 'C';
  if (optionD && optionD.trim().toLowerCase() === lower) return 'D';

  return null;
}

export function parseCsvString(
  rawText: string,
  existingQuestions: QuestionDraft[] = [],
  sourceTag?: string
): CsvParseResult {
  let text = rawText.trim();
  if (text.charCodeAt(0) === 0xfeff) {
    text = text.slice(1).trim();
  }

  if (!text) {
    return {
      rows: [],
      validCount: 0,
      invalidCount: 0,
      duplicateCount: 0,
      usedPositionalFallback: false,
      delimiter: ',',
      detectedMapping: [],
    };
  }

  const firstLine = text.split(/\r\n|\n|\r/)[0] || '';
  const delimiter = detectDelimiter(firstLine);
  const rawRecords = parseCsvRecords(text, delimiter);

  if (rawRecords.length === 0) {
    return {
      rows: [],
      validCount: 0,
      invalidCount: 0,
      duplicateCount: 0,
      usedPositionalFallback: false,
      delimiter,
      detectedMapping: [],
    };
  }

  const firstRow = rawRecords[0];
  const normalizedFirst = firstRow.map(normalizeHeader);
  const hasRecognizedHeader =
    normalizedFirst.includes('question_text') ||
    (normalizedFirst.includes('option_a') && normalizedFirst.includes('option_b')) ||
    (normalizedFirst.includes('correct_option') && normalizedFirst.includes('marks'));

  const positionalFallbackAllowed =
    !hasRecognizedHeader && rawRecords.every((r) => r.length >= 6);

  let colMap = {
    question_text: 0,
    option_a: 1,
    option_b: 2,
    option_c: 3,
    option_d: 4,
    correct_option: 5,
    marks: 6,
    negative_marks: -1,
  };

  let dataRows: string[][];
  let usedPositionalFallback = false;
  const detectedMapping: ColumnMappingEntry[] = [];

  if (hasRecognizedHeader) {
    dataRows = rawRecords.slice(1);
    const newMap: Record<string, number> = {};
    normalizedFirst.forEach((h, idx) => {
      if (!(h in newMap)) {
        newMap[h] = idx;
      }
    });
    colMap = {
      question_text: newMap['question_text'] ?? -1,
      option_a: newMap['option_a'] ?? -1,
      option_b: newMap['option_b'] ?? -1,
      option_c: newMap['option_c'] ?? -1,
      option_d: newMap['option_d'] ?? -1,
      correct_option: newMap['correct_option'] ?? -1,
      marks: newMap['marks'] ?? -1,
      negative_marks: newMap['negative_marks'] ?? -1,
    };
    const labels: Array<[keyof typeof colMap, string]> = [
      ['question_text', 'Question'],
      ['option_a', 'Option A'],
      ['option_b', 'Option B'],
      ['option_c', 'Option C'],
      ['option_d', 'Option D'],
      ['correct_option', 'Answer'],
      ['marks', 'Marks'],
      ['negative_marks', 'Negative Marks'],
    ];
    for (const [key, label] of labels) {
      const idx = colMap[key];
      if (idx >= 0 && firstRow[idx] !== undefined) {
        detectedMapping.push({ field: label, header: firstRow[idx] });
      }
    }
  } else if (positionalFallbackAllowed) {
    usedPositionalFallback = true;
    dataRows = rawRecords;
    detectedMapping.push(
      { field: 'Question', header: 'Column 1 (positional)' },
      { field: 'Option A', header: 'Column 2 (positional)' },
      { field: 'Option B', header: 'Column 3 (positional)' },
      { field: 'Option C', header: 'Column 4 (positional)' },
      { field: 'Option D', header: 'Column 5 (positional)' },
      { field: 'Answer', header: 'Column 6 (positional)' }
    );
  } else {
    return {
      rows: [],
      validCount: 0,
      invalidCount: 0,
      duplicateCount: 0,
      usedPositionalFallback: false,
      delimiter,
      detectedMapping: [],
      unparseableReason:
        'Unrecognized CSV headers and rows do not have 6 columns for positional mapping. Use headers like questiontext, A, B, C, D, Answer 1 (or download the template).',
    };
  }

  const rows: ParsedCsvQuestion[] = [];
  // Ignore rows belonging to the same CSV source so re-parsing replaces cleanly without self-duplicating
  const seenKeys = new Set(
    existingQuestions
      .filter((q) => !sourceTag || q.source !== sourceTag)
      .map(normalizeQuestionKey)
  );

  dataRows.forEach((record, index) => {
    const rowNumber = index + (hasRecognizedHeader ? 2 : 1);
    const getCell = (idx: number) => (idx >= 0 ? (record[idx]?.trim() ?? '') : '');

    const questionText = getCell(colMap.question_text);
    const optionA = getCell(colMap.option_a);
    const optionB = getCell(colMap.option_b);
    const rawOptionC = getCell(colMap.option_c);
    const optionC = rawOptionC && rawOptionC.toUpperCase() !== 'N/A' ? rawOptionC : '';
    const rawOptionD = getCell(colMap.option_d);
    const optionD = rawOptionD && rawOptionD.toUpperCase() !== 'N/A' ? rawOptionD : '';
    const rawCorrectInput = getCell(colMap.correct_option);
    const resolvedCorrect = resolveCorrectOption(
      rawCorrectInput,
      optionA,
      optionB,
      optionC,
      optionD
    );

    const rawMarksStr = getCell(colMap.marks);
    const parsedMarks = rawMarksStr === '' ? 1 : Number(rawMarksStr);
    const isMarksValid =
      rawMarksStr === '' || (Number.isInteger(parsedMarks) && parsedMarks > 0);
    const marks = isMarksValid ? parsedMarks : 1;

    const rawNegStr = getCell(colMap.negative_marks);
    const parsedNeg = rawNegStr === '' ? 0 : Number(rawNegStr);
    const isNegValid =
      rawNegStr === '' || (Number.isFinite(parsedNeg) && parsedNeg >= 0);
    const negativeMarks = isNegValid ? parsedNeg : 0;

    let isValid = true;
    let isDuplicate = false;
    let errorReason: string | undefined;

    if (!questionText) {
      isValid = false;
      errorReason = `Row ${rowNumber}: Missing question prompt`;
    } else if (!optionA || !optionB) {
      isValid = false;
      errorReason = `Row ${rowNumber}: Option A and Option B are required`;
    } else if (!resolvedCorrect) {
      isValid = false;
      errorReason = `Row ${rowNumber}: Invalid correct option "${rawCorrectInput}". Answer must be A, B, C, or D (or 1-4)`;
    } else if (resolvedCorrect === 'C' && !optionC) {
      isValid = false;
      errorReason = `Row ${rowNumber}: Correct option C is specified, but Option C is empty`;
    } else if (resolvedCorrect === 'D' && !optionD) {
      isValid = false;
      errorReason = `Row ${rowNumber}: Correct option D is specified, but Option D is empty`;
    } else if (!isMarksValid) {
      isValid = false;
      errorReason = `Row ${rowNumber}: Marks must be a positive integer`;
    } else if (!isNegValid) {
      isValid = false;
      errorReason = `Row ${rowNumber}: Negative marks must be 0 or greater`;
    } else {
      const key = normalizeQuestionKey({
        questionText,
        optionA,
        optionB,
        optionC,
        optionD,
      });
      if (seenKeys.has(key)) {
        isValid = false;
        isDuplicate = true;
        errorReason = `Row ${rowNumber}: Duplicate question (already staged or repeated in CSV)`;
      } else {
        seenKeys.add(key);
      }
    }

    rows.push({
      rowNumber,
      questionText,
      optionA,
      optionB,
      optionC: optionC || 'N/A',
      optionD: optionD || 'N/A',
      correctOption: resolvedCorrect ?? 'A',
      marks,
      negativeMarks,
      isValid,
      isDuplicate,
      errorReason,
    });
  });

  const validCount = rows.filter((r) => r.isValid).length;
  const invalidCount = rows.filter((r) => !r.isValid && !r.isDuplicate).length;
  const duplicateCount = rows.filter((r) => r.isDuplicate).length;

  return {
    rows,
    validCount,
    invalidCount,
    duplicateCount,
    usedPositionalFallback,
    delimiter,
    detectedMapping,
  };
}

export type StagingAction =
  | { type: 'HYDRATE'; questions: QuestionDraft[] }
  | { type: 'ADD_MANUAL'; question: Omit<QuestionDraft, 'source'> }
  | { type: 'REPLACE_CSV_SOURCE'; source: string; questions: Omit<QuestionDraft, 'source'>[] }
  | { type: 'REMOVE_CSV_SOURCE'; source: string }
  | { type: 'UPDATE_AT'; index: number; question: QuestionDraft }
  | { type: 'REMOVE_AT'; index: number }
  | { type: 'RESET' };

export function stagingReducer(
  state: QuestionDraft[],
  action: StagingAction
): QuestionDraft[] {
  switch (action.type) {
    case 'HYDRATE': {
      if (state.length > 0) return state;
      return action.questions.map((q) => ({
        ...q,
        source: q.source ?? 'existing',
      }));
    }
    case 'ADD_MANUAL': {
      return [...state, { ...action.question, source: 'manual' }];
    }
    case 'REPLACE_CSV_SOURCE': {
      const preserved = state.filter((q) => q.source !== action.source);
      const seen = new Set(preserved.map(normalizeQuestionKey));
      const incoming: QuestionDraft[] = [];
      for (const q of action.questions) {
        const key = normalizeQuestionKey(q);
        if (!seen.has(key)) {
          seen.add(key);
          incoming.push({ ...q, source: action.source });
        }
      }
      return [...preserved, ...incoming];
    }
    case 'REMOVE_CSV_SOURCE': {
      return state.filter((q) => q.source !== action.source);
    }
    case 'UPDATE_AT': {
      return state.map((q, idx) => (idx === action.index ? action.question : q));
    }
    case 'REMOVE_AT': {
      return state.filter((_, idx) => idx !== action.index);
    }
    case 'RESET': {
      return [];
    }
    default:
      return state;
  }
}
