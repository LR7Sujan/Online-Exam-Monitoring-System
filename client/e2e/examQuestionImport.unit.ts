import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  normalizeHeader,
  parseCsvString,
  stagingReducer,
  type QuestionDraft,
} from '../src/components/admin/examQuestionImport.ts';

describe('examQuestionImport parser', () => {
  it('parses the reproduction CSV with 3 valid questions, B/C/C answers, and default marks 1', () => {
    const reproCsv = [
      'questiontext,A,B,C,D,Answer 1',
      'What is the capital of Karnataka?,Mysuru,Bengaluru,Mangaluru,Hubballi,B',
      'Which protocol is used to load web pages?,FTP,SMTP,HTTP,SSH,C',
      '"Which numbers come next in the sequence: 2, 4, 8?",10,12,16,20,C',
    ].join('\n');

    const res = parseCsvString(reproCsv, [], 'csv:paste');
    assert.equal(res.validCount, 3);
    assert.equal(res.invalidCount, 0);
    assert.equal(res.duplicateCount, 0);
    assert.equal(res.usedPositionalFallback, false);
    assert.equal(res.rows[2].questionText, 'Which numbers come next in the sequence: 2, 4, 8?');
    assert.deepEqual(
      res.rows.map((r) => r.correctOption),
      ['B', 'C', 'C']
    );
    assert.deepEqual(
      res.rows.map((r) => r.marks),
      [1, 1, 1]
    );
  });

  it('normalizes all documented header aliases', () => {
    for (const h of ['questiontext', 'question', 'question_text', 'questiontxt', 'text']) {
      assert.equal(normalizeHeader(h), 'question_text');
    }
    for (const [alias, expected] of [
      ['a', 'option_a'],
      ['optiona', 'option_a'],
      ['option_a', 'option_a'],
      ['opta', 'option_a'],
      ['option a', 'option_a'],
      ['1', 'option_a'],
      ['b', 'option_b'],
      ['2', 'option_b'],
      ['c', 'option_c'],
      ['3', 'option_c'],
      ['d', 'option_d'],
      ['4', 'option_d'],
    ]) {
      assert.equal(normalizeHeader(alias), expected);
    }
    for (const h of [
      'answer',
      'answer 1',
      'answer1',
      'correct',
      'correctanswer',
      'correct_option',
      'correctopt',
      'key',
    ]) {
      assert.equal(normalizeHeader(h), 'correct_option');
    }
    for (const h of ['marks', 'mark', 'points', 'score']) {
      assert.equal(normalizeHeader(h), 'marks');
    }
    for (const h of ['negativemarks', 'negative_marks', 'penalty']) {
      assert.equal(normalizeHeader(h), 'negative_marks');
    }
  });

  it('handles UTF-8 BOM, CRLF, doubled quotes, quoted newlines, trailing blank lines, and semicolon/tab delimiters', () => {
    const semiCsv = [
      '\uFEFFquestiontxt;1;2;3;4;key;score;penalty',
      '"Line 1\n""Quoted""";Alpha;Beta;Gamma;Delta;Beta;2;0.5',
      '',
      '',
    ].join('\r\n');
    const semiRes = parseCsvString(semiCsv);
    assert.equal(semiRes.delimiter, ';');
    assert.equal(semiRes.validCount, 1);
    assert.equal(semiRes.rows[0].questionText, 'Line 1\n"Quoted"');
    assert.equal(semiRes.rows[0].correctOption, 'B'); // matched full option text "Beta"
    assert.equal(semiRes.rows[0].marks, 2);
    assert.equal(semiRes.rows[0].negativeMarks, 0.5);

    const tabCsv = 'question\toption a\toption b\toption c\toption d\tcorrect\nQ1?\tYes\tNo\t\t\t1';
    const tabRes = parseCsvString(tabCsv);
    assert.equal(tabRes.delimiter, '\t');
    assert.equal(tabRes.validCount, 1);
    assert.equal(tabRes.rows[0].correctOption, 'A'); // numeric 1 -> A
  });

  it('uses positional fallback when header is absent/unrecognized and every row has 6+ columns', () => {
    const headerless = [
      'Capital of France?,London,Paris,Berlin,Madrid,B',
      '2 + 2?,3,4,5,6,2',
    ].join('\n');
    const res = parseCsvString(headerless);
    assert.equal(res.usedPositionalFallback, true);
    assert.equal(res.validCount, 2);
    assert.deepEqual(
      res.rows.map((r) => r.correctOption),
      ['B', 'B']
    );
  });

  it('reports invalid answers and missing options per row', () => {
    const badCsv = [
      'question,A,B,C,D,answer',
      'Missing B?,OptA,,OptC,OptD,A',
      'Bad answer?,OptA,OptB,OptC,OptD,Z',
      'Empty C answer?,OptA,OptB,,OptD,C',
    ].join('\n');
    const res = parseCsvString(badCsv);
    assert.equal(res.validCount, 0);
    assert.equal(res.invalidCount, 3);
    assert.match(res.rows[0].errorReason ?? '', /Option A and Option B are required/);
    assert.match(res.rows[1].errorReason ?? '', /Invalid correct option/);
    assert.match(res.rows[2].errorReason ?? '', /Option C is empty/);
  });
});

describe('stagingReducer', () => {
  it('re-parsing same CSV source creates no duplicates and preserves manual questions', () => {
    let state: QuestionDraft[] = [];
    state = stagingReducer(state, {
      type: 'ADD_MANUAL',
      question: {
        questionText: 'Manual Q1?',
        optionA: 'Yes',
        optionB: 'No',
        optionC: '',
        optionD: '',
        correctOption: 'A',
        marks: 2,
      },
    });

    const csvBatch: Omit<QuestionDraft, 'source'>[] = [
      {
        questionText: 'CSV Q1?',
        optionA: '1',
        optionB: '2',
        optionC: '3',
        optionD: '4',
        correctOption: 'B',
        marks: 1,
      },
    ];

    state = stagingReducer(state, {
      type: 'REPLACE_CSV_SOURCE',
      source: 'csv:paste',
      questions: csvBatch,
    });
    assert.equal(state.length, 2);

    // Re-parse the exact same CSV source
    state = stagingReducer(state, {
      type: 'REPLACE_CSV_SOURCE',
      source: 'csv:paste',
      questions: csvBatch,
    });
    assert.equal(state.length, 2);
    assert.equal(state[0].questionText, 'Manual Q1?');
    assert.equal(state[0].source, 'manual');

    // Removing CSV source keeps manual question intact
    state = stagingReducer(state, {
      type: 'REMOVE_CSV_SOURCE',
      source: 'csv:paste',
    });
    assert.equal(state.length, 1);
    assert.equal(state[0].questionText, 'Manual Q1?');
  });
});
