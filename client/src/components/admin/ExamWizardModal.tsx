import { useState, useRef, useEffect, useReducer } from 'react';
import { motion } from 'framer-motion';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import {
  AlertCircle,
  ArrowLeft,
  ArrowRight,
  CheckCircle2,
  Clock,
  Download,
  FileSpreadsheet,
  FileText,
  Pencil,
  Plus,
  Save,
  ShieldAlert,
  Sparkles,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import { Modal } from '../ui/Modal';
import { NeonButton } from '../ui/NeonButton';
import { QuantityStepperInput } from '../ui/QuantityStepperInput';
import { useToast } from '../ui/useToast';
import { api } from '../../lib/api';
import type { AnswerOption, ExamItem } from '../../types/domain';
import {
  StrictProctoringSettingsPanel,
  STRICTNESS_PRESET_VALUES,
  type StrictProctoringSettingsValue,
} from './StrictProctoringSettingsPanel';
import {
  CSV_TEMPLATE_CONTENT,
  parseCsvString,
  stagingReducer,
  type ColumnMappingEntry,
  type ParsedCsvQuestion,
  type QuestionDraft,
} from './examQuestionImport';

export type { ParsedCsvQuestion, QuestionDraft };

interface ExamWizardModalProps {
  isOpen: boolean;
  editingExam?: ExamItem | null;
  onClose: () => void;
  onSuccess: (exam: ExamItem) => void;
}

interface StepIssue {
  field: string;
  message: string;
  targetId: string;
  step: 1 | 2 | 3;
}

interface StepErrorGroup {
  step: 1 | 2 | 3;
  stepName: string;
  errors: StepIssue[];
}

export function ExamWizardModal({
  isOpen,
  editingExam,
  onClose,
  onSuccess,
}: ExamWizardModalProps) {
  const queryClient = useQueryClient();
  const toast = useToast();
  const fileInputRef = useRef<HTMLInputElement>(null);

  const [currentStep, setCurrentStep] = useState<1 | 2 | 3>(1);

  // Step 1: Details
  const [title, setTitle] = useState(editingExam?.title ?? '');
  const [description, setDescription] = useState(editingExam?.description ?? '');
  const [durationMinutes, setDurationMinutes] = useState(editingExam?.duration_minutes ?? 60);

  // Step 2: Windows & Threshold
  const nowStr = new Date().toISOString().slice(0, 16);
  const weekLaterStr = new Date(Date.now() + 7 * 24 * 3600 * 1000).toISOString().slice(0, 16);
  const [startWindow, setStartWindow] = useState(
    editingExam?.start_window ? new Date(editingExam.start_window).toISOString().slice(0, 16) : nowStr
  );
  const [endWindow, setEndWindow] = useState(
    editingExam?.end_window ? new Date(editingExam.end_window).toISOString().slice(0, 16) : weekLaterStr
  );
  const [minTrustScore, setMinTrustScore] = useState(editingExam?.min_trust_score ?? 50);
  const [maxExtensionMins, setMaxExtensionMins] = useState(editingExam?.max_extension_mins ?? 30);
  const [shuffleQuestions, setShuffleQuestions] = useState(editingExam?.shuffle_questions !== undefined ? Boolean(editingExam.shuffle_questions) : true);
  const [shuffleOptions, setShuffleOptions] = useState(editingExam?.shuffle_options !== undefined ? Boolean(editingExam.shuffle_options) : true);
  const [recordVideo, setRecordVideo] = useState(editingExam?.record_video !== undefined ? Boolean(editingExam.record_video) : true);
  const [recordAudio, setRecordAudio] = useState(editingExam?.record_audio !== undefined ? Boolean(editingExam.record_audio) : false);
  const [strictProctoring, setStrictProctoring] = useState<StrictProctoringSettingsValue>({
    strictBehaviorEnabled: editingExam?.strict_behavior_enabled !== undefined ? Boolean(editingExam.strict_behavior_enabled) : true,
    strictnessPreset: editingExam?.strictness_preset ?? 'STRICT',
    behaviorWarningBudget: editingExam?.behavior_warning_budget ?? null,
    behaviorThresholds: { ...STRICTNESS_PRESET_VALUES.STRICT },
    lipMovementMode: editingExam?.lip_movement_mode ?? 'LIP_ONLY',
    liveGuidanceEnabled: editingExam?.live_guidance_enabled !== undefined ? Boolean(editingExam.live_guidance_enabled) : true,
  });

  // Step 3: Questions (single source of truth)
  const [questions, dispatchQuestions] = useReducer(stagingReducer, []);
  const questionsRef = useRef<QuestionDraft[]>(questions);
  questionsRef.current = questions;
  const lastParsedPasteTextRef = useRef<string>('');
  const inFlightFileParseRef = useRef<Promise<QuestionDraft[]> | null>(null);
  const isSubmittingRef = useRef(false);
  const idempotencyKeyRef = useRef<string>(
    typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
      ? crypto.randomUUID()
      : `${Date.now()}-${Math.random()}`
  );
  const [isResolvingPublish, setIsResolvingPublish] = useState(false);
  const [editingQuestionIdx, setEditingQuestionIdx] = useState<number | null>(null);
  const [csvMode, setCsvMode] = useState(false);
  const [csvTab, setCsvTab] = useState<'upload' | 'paste'>('paste');
  const [csvText, setCsvText] = useState('');
  const [csvFile, setCsvFile] = useState<File | null>(null);
  const [parsedRows, setParsedRows] = useState<ParsedCsvQuestion[]>([]);
  const [detectedMapping, setDetectedMapping] = useState<ColumnMappingEntry[]>([]);
  const [usedPositionalFallback, setUsedPositionalFallback] = useState(false);
  const [pendingCsvClear, setPendingCsvClear] = useState<string | null>(null);
  const [csvNotice, setCsvNotice] = useState<string | null>(null);
  const [showDiscardModal, setShowDiscardModal] = useState(false);
  const skipNextDebounceRef = useRef(false);

  // Reset wizard state cleanly whenever the modal opens for a new or different exam
  useEffect(() => {
    if (!isOpen) {
      setShowDiscardModal(false);
      return;
    }
    setCurrentStep(1);
    setTitle(editingExam?.title ?? '');
    setDescription(editingExam?.description ?? '');
    setDurationMinutes(editingExam?.duration_minutes ?? 60);
    const freshNow = new Date().toISOString().slice(0, 16);
    const freshLater = new Date(Date.now() + 7 * 24 * 3600 * 1000).toISOString().slice(0, 16);
    setStartWindow(
      editingExam?.start_window ? new Date(editingExam.start_window).toISOString().slice(0, 16) : freshNow
    );
    setEndWindow(
      editingExam?.end_window ? new Date(editingExam.end_window).toISOString().slice(0, 16) : freshLater
    );
    setMinTrustScore(editingExam?.min_trust_score ?? 50);
    setMaxExtensionMins(editingExam?.max_extension_mins ?? 30);
    setShuffleQuestions(
      editingExam?.shuffle_questions !== undefined ? Boolean(editingExam.shuffle_questions) : true
    );
    setShuffleOptions(
      editingExam?.shuffle_options !== undefined ? Boolean(editingExam.shuffle_options) : true
    );
    setRecordVideo(editingExam?.record_video !== undefined ? Boolean(editingExam.record_video) : true);
    setRecordAudio(editingExam?.record_audio !== undefined ? Boolean(editingExam.record_audio) : false);
    setCsvMode(false);
    setCsvTab('paste');
    setCsvText('');
    setCsvFile(null);
    setParsedRows([]);
    setDetectedMapping([]);
    setUsedPositionalFallback(false);
    setPendingCsvClear(null);
    setCsvError(null);
    setCsvNotice(null);
    setEditingQuestionIdx(null);
    setShowPublishModal(false);
    setPublishErrors([]);
    setTouched({});
    lastParsedPasteTextRef.current = '';
    questionsRef.current = [];
    idempotencyKeyRef.current =
      typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
        ? crypto.randomUUID()
        : `${Date.now()}-${Math.random()}`;
    dispatchQuestions({ type: 'RESET' });
  }, [isOpen, editingExam]);

  // Hydrate staged questions when editing an existing exam/draft
  useEffect(() => {
    if (!isOpen || !editingExam?.id) return;
    let active = true;
    api
      .get<{
        exam: ExamItem;
        questions?: Array<{
          question_text: string;
          option_a: string;
          option_b: string;
          option_c: string | null;
          option_d: string | null;
          correct_option: AnswerOption;
          marks: number;
        }>;
      }>(`/exams/${editingExam.id}`)
      .then((res) => {
        if (!active || !res.questions || res.questions.length === 0) return;
        dispatchQuestions({
          type: 'HYDRATE',
          questions: res.questions.map((q) => ({
            questionText: q.question_text,
            optionA: q.option_a,
            optionB: q.option_b,
            optionC: q.option_c || '',
            optionD: q.option_d || '',
            correctOption: q.correct_option,
            marks: q.marks,
            source: 'existing',
          })),
        });
      })
      .catch(() => {
        // Ignore hydration errors; manual/CSV staging remains available
      });
    return () => {
      active = false;
    };
  }, [isOpen, editingExam?.id]);
  const [csvError, setCsvError] = useState<string | null>(null);
  const [isDragging, setIsDragging] = useState(false);

  // New Question Form state
  const [newQText, setNewQText] = useState('');
  const [newOptA, setNewOptA] = useState('');
  const [newOptB, setNewOptB] = useState('');
  const [newOptC, setNewOptC] = useState('');
  const [newOptD, setNewOptD] = useState('');
  const [newCorrect, setNewCorrect] = useState<AnswerOption>('A');
  const [newMarks, setNewMarks] = useState(2);
  const [newQError, setNewQError] = useState<string | null>(null);

  // Validation Tracking
  const [touched, setTouched] = useState<Record<string, boolean>>({});
  const [showPublishModal, setShowPublishModal] = useState(false);
  const [publishErrors, setPublishErrors] = useState<StepErrorGroup[]>([]);

  // Validation Calculations
  const getStep1Errors = () => {
    const errs: Record<string, string> = {};
    if (!title.trim()) {
      errs.title = 'Title is required';
    }
    if (!description.trim()) {
      errs.description = 'Syllabus/instructions is required';
    } else if (description.trim().length < 20) {
      errs.description = `Syllabus must be at least 20 characters (currently ${description.trim().length})`;
    }
    const dur = Number(durationMinutes);
    if (!Number.isInteger(dur) || dur < 1 || dur > 600) {
      errs.durationMinutes = 'Duration must be an integer between 1 and 600 minutes';
    }
    return errs;
  };

  const getStep2Errors = () => {
    const errs: Record<string, string> = {};
    if (!startWindow) {
      errs.startWindow = 'Start window is required';
    }
    if (!endWindow) {
      errs.endWindow = 'End window is required';
    }
    if (startWindow && endWindow) {
      const s = new Date(startWindow).getTime();
      const e = new Date(endWindow).getTime();
      if (Number.isNaN(s)) {
        errs.startWindow = 'Invalid start window date';
      }
      if (Number.isNaN(e)) {
        errs.endWindow = 'Invalid end window date';
      }
      if (!Number.isNaN(s) && !Number.isNaN(e)) {
        if (e <= s) {
          errs.endWindow = 'End window must be after start window';
        } else {
          const windowMinutes = (e - s) / (60 * 1000);
          const dur = Number(durationMinutes) || 60;
          if (windowMinutes < dur) {
            errs.endWindow = `Window duration (${Math.round(windowMinutes)}m) must be at least equal to exam duration (${dur}m)`;
          }
        }
      }
    }
    const trust = Number(minTrustScore);
    if (Number.isNaN(trust) || trust < 0 || trust > 100) {
      errs.minTrustScore = 'Minimum trust score must be between 0 and 100';
    }
    const ext = Number(maxExtensionMins);
    if (Number.isNaN(ext) || ext < 0 || ext > 120) {
      errs.maxExtensionMins = 'Max extra time must be between 0 and 120 minutes';
    }
    return errs;
  };

  const getStep3Errors = () => {
    const errs: Record<string, string> = {};
    if (questions.length === 0) {
      errs.questions = `Curated Questions: ${questions.length} staged. Add at least 1`;
    }
    return errs;
  };

  const step1Errors = getStep1Errors();
  const step2Errors = getStep2Errors();
  const step3Errors = getStep3Errors();

  const isStep1Valid = Object.keys(step1Errors).length === 0;
  const isStep2Valid = Object.keys(step2Errors).length === 0;
  const isStep3Valid = Object.keys(step3Errors).length === 0;

  // Step Navigation Gating
  const handleStepClick = (targetStep: 1 | 2 | 3) => {
    if (targetStep === 1) {
      setCurrentStep(1);
      return;
    }
    if (targetStep === 2) {
      if (!isStep1Valid) {
        setTouched((prev) => ({ ...prev, title: true, description: true, durationMinutes: true }));
        return;
      }
      setCurrentStep(2);
      return;
    }
    if (targetStep === 3) {
      if (!isStep1Valid) {
        setTouched((prev) => ({ ...prev, title: true, description: true, durationMinutes: true }));
        setCurrentStep(1);
        return;
      }
      if (!isStep2Valid) {
        setTouched((prev) => ({ ...prev, startWindow: true, endWindow: true, minTrustScore: true }));
        setCurrentStep(2);
        return;
      }
      setCurrentStep(3);
    }
  };

  const handleContinue = () => {
    if (currentStep === 1) {
      if (!isStep1Valid) {
        setTouched((prev) => ({ ...prev, title: true, description: true, durationMinutes: true }));
        return;
      }
      setCurrentStep(2);
    } else if (currentStep === 2) {
      if (!isStep2Valid) {
        setTouched((prev) => ({ ...prev, startWindow: true, endWindow: true, minTrustScore: true }));
        return;
      }
      setCurrentStep(3);
    }
  };

  // Save Exam Mutation
  const saveExamMutation = useMutation({
    mutationFn: async ({
      isPublished,
      resolvedQuestions,
    }: {
      isPublished: boolean;
      resolvedQuestions: QuestionDraft[];
    }) => {
      let savedExam: ExamItem;
      const payload: Record<string, unknown> = {
        title: title.trim(),
        description: description.trim() || undefined,
        durationMinutes: Number(durationMinutes) || 60,
        minTrustScore: Number(minTrustScore) || 50,
        maxExtensionMins: Number.isFinite(Number(maxExtensionMins)) ? Number(maxExtensionMins) : 30,
        shuffleQuestions,
        shuffleOptions,
        recordVideo,
        recordAudio,
        strictBehaviorEnabled: strictProctoring.strictBehaviorEnabled,
        strictnessPreset: strictProctoring.strictnessPreset,
        behaviorWarningBudget: strictProctoring.behaviorWarningBudget,
        behaviorThresholds: strictProctoring.behaviorThresholds,
        lipMovementMode: strictProctoring.lipMovementMode,
        liveGuidanceEnabled: strictProctoring.liveGuidanceEnabled,
        startWindow: startWindow ? new Date(startWindow).toISOString() : undefined,
        endWindow: endWindow ? new Date(endWindow).toISOString() : undefined,
        isPublished,
      };

      if (resolvedQuestions.length > 0) {
        payload.questions = resolvedQuestions.map((q, idx) => ({
          questionText: q.questionText,
          optionA: q.optionA,
          optionB: q.optionB,
          optionC: q.optionC || 'N/A',
          optionD: q.optionD || 'N/A',
          correctOption: q.correctOption,
          marks: q.marks,
          negativeMarks: q.negativeMarks ?? 0,
          orderIndex: idx + 1,
        }));
      } else if (editingExam && !editingExam.is_published) {
        payload.questions = [];
      }

      if (editingExam) {
        savedExam = await api.patch<ExamItem & { question_count?: number }>(
          `/exams/${editingExam.id}`,
          payload
        );
      } else {
        savedExam = await api.post<ExamItem & { question_count?: number }>('/exams', payload, {
          headers: { 'Idempotency-Key': idempotencyKeyRef.current },
        });
      }

      return savedExam;
    },
    onSuccess: (savedExam) => {
      queryClient.invalidateQueries({ queryKey: ['proctor-exams-list'] });
      queryClient.invalidateQueries({ queryKey: ['admin-exams'] });
      const savedCount = (savedExam as ExamItem & { question_count?: number }).question_count;
      if (typeof savedCount === 'number' && savedCount > 0) {
        toast.success(
          `${savedCount} ${savedCount === 1 ? 'question' : 'questions'} saved`,
          savedExam.is_published
            ? 'Examination published and persisted.'
            : 'Draft examination saved.'
        );
      }
      onSuccess(savedExam);
      onClose();
    },
    onError: (err: unknown) => {
      const apiErr = err as {
        message?: string;
        response?: {
          data?: {
            message?: string;
            error?: { message?: string; details?: Array<{ path?: (string | number)[]; message?: string }> };
            errors?: Array<{ path?: (string | number)[]; message?: string }>;
          };
        };
      };
      const data = apiErr?.response?.data;
      const details = data?.error?.details ?? data?.errors;
      const issues: StepIssue[] = [];

      if (Array.isArray(details) && details.length > 0) {
        for (const d of details) {
          const fieldKey = String(d.path?.[0] ?? 'server');
          const msg = d.message || 'Validation failed';
          if (fieldKey === 'title') {
            issues.push({ field: 'Title', message: msg, targetId: 'exam-wizard-title', step: 1 });
          } else if (fieldKey === 'description') {
            issues.push({
              field: 'Syllabus & Instructions',
              message: msg,
              targetId: 'exam-wizard-description',
              step: 1,
            });
          } else if (fieldKey === 'questions') {
            issues.push({
              field: 'Curated Questions',
              message: msg,
              targetId: 'exam-wizard-new-qtext',
              step: 3,
            });
          } else {
            issues.push({ field: fieldKey, message: msg, targetId: 'exam-wizard-title', step: 1 });
          }
        }
      } else {
        const msg =
          data?.error?.message ||
          data?.message ||
          apiErr?.message ||
          'Failed to save examination. Please try again.';
        issues.push({
          field: 'Server Error',
          message: msg,
          targetId: 'exam-wizard-new-qtext',
          step: 3,
        });
      }

      setPublishErrors([
        {
          step: issues[0]?.step ?? 3,
          stepName: 'Server Validation',
          errors: issues,
        },
      ]);
      setShowPublishModal(true);
    },
    onSettled: () => {
      isSubmittingRef.current = false;
      setIsResolvingPublish(false);
    },
  });

  // Add individual question draft
  const handleAddQuestion = () => {
    setNewQError(null);
    if (!newQText.trim()) {
      setNewQError('Question prompt is required');
      return;
    }
    if (!newOptA.trim() || !newOptB.trim()) {
      setNewQError('Option A and Option B are required');
      return;
    }
    if (newCorrect === 'C' && (!newOptC.trim() || newOptC === 'N/A')) {
      setNewQError('Option C is empty but designated as the correct option');
      return;
    }
    if (newCorrect === 'D' && (!newOptD.trim() || newOptD === 'N/A')) {
      setNewQError('Option D is empty but designated as the correct option');
      return;
    }
    if (newMarks <= 0) {
      setNewQError('Marks must be greater than 0');
      return;
    }

    const draft: Omit<QuestionDraft, 'source'> = {
      questionText: newQText.trim(),
      optionA: newOptA.trim(),
      optionB: newOptB.trim(),
      optionC: newOptC.trim() || 'N/A',
      optionD: newOptD.trim() || 'N/A',
      correctOption: newCorrect,
      marks: Number(newMarks),
    };
    if (editingQuestionIdx !== null) {
      const existing = questions[editingQuestionIdx];
      // Promote edited questions to 'manual' so subsequent CSV re-imports never overwrite user edits
      dispatchQuestions({
        type: 'UPDATE_AT',
        index: editingQuestionIdx,
        question: { ...draft, id: existing?.id, source: 'manual' },
      });
      setEditingQuestionIdx(null);
    } else {
      dispatchQuestions({ type: 'ADD_MANUAL', question: draft });
    }
    setNewQText('');
    setNewOptA('');
    setNewOptB('');
    setNewOptC('');
    setNewOptD('');
    setNewCorrect('A');
    setNewMarks(2);
    setNewQError(null);
  };

  // CSV Template Downloader
  const handleDownloadTemplate = () => {
    const blob = new Blob([CSV_TEMPLATE_CONTENT], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.setAttribute('download', 'exam_questions_template.csv');
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
  };

  // Auto-parse & stage CSV (Text or File), returning the resolved questions collection
  const applyCsvImport = (raw: string, sourceTag: string, notify: boolean): QuestionDraft[] => {
    setCsvError(null);
    setCsvNotice(null);
    setPendingCsvClear(null);
    try {
      const current = questionsRef.current;
      const result = parseCsvString(raw, current, sourceTag);
      setDetectedMapping(result.detectedMapping);
      setUsedPositionalFallback(result.usedPositionalFallback);
      if (sourceTag === 'csv:paste') {
        lastParsedPasteTextRef.current = raw;
      }
      if (result.unparseableReason) {
        setCsvError(result.unparseableReason);
        setParsedRows([]);
        return current;
      }
      if (result.rows.length === 0) {
        setCsvError(
          'No question rows found. Ensure your CSV has a header row and at least one question row.'
        );
        setParsedRows([]);
        return current;
      }
      setParsedRows(result.rows);
      const validRows = result.rows.filter((r) => r.isValid);
      const action = {
        type: 'REPLACE_CSV_SOURCE' as const,
        source: sourceTag,
        questions: validRows.map((r) => ({
          questionText: r.questionText,
          optionA: r.optionA,
          optionB: r.optionB,
          optionC: r.optionC,
          optionD: r.optionD,
          correctOption: r.correctOption,
          marks: r.marks,
          negativeMarks: r.negativeMarks,
        })),
      };
      const resolved = stagingReducer(current, action);
      questionsRef.current = resolved;
      dispatchQuestions(action);
      if (notify && validRows.length > 0) {
        toast.success(
          `${validRows.length} ${validRows.length === 1 ? 'question' : 'questions'} staged`,
          'Valid CSV rows were automatically added to the exam blueprint.'
        );
      }
      return resolved;
    } catch (err) {
      setCsvError(err instanceof Error ? err.message : 'Failed to parse CSV file');
      setParsedRows([]);
      return questionsRef.current;
    }
  };

  // Resolve pending/in-flight CSV parses and return the authoritative staged collection
  const resolveFinalQuestions = async (): Promise<QuestionDraft[]> => {
    if (inFlightFileParseRef.current) {
      await inFlightFileParseRef.current;
    }
    let latest = questionsRef.current;
    if (
      csvMode &&
      csvTab === 'paste' &&
      csvText.trim() &&
      lastParsedPasteTextRef.current !== csvText
    ) {
      latest = applyCsvImport(csvText, 'csv:paste', false);
    }
    return latest;
  };

  // Debounced auto-parse when typing in the CSV textarea (300ms)
  useEffect(() => {
    if (!isOpen || !csvMode || csvTab !== 'paste') return;
    if (skipNextDebounceRef.current) {
      skipNextDebounceRef.current = false;
      return;
    }
    const timer = window.setTimeout(() => {
      if (!csvText.trim()) {
        setParsedRows([]);
        setDetectedMapping([]);
        setUsedPositionalFallback(false);
        setCsvError(null);
        const hasPasteRows = questions.some((q) => q.source === 'csv:paste');
        if (hasPasteRows) {
          setPendingCsvClear('csv:paste');
        }
        return;
      }
      applyCsvImport(csvText, 'csv:paste', false);
    }, 300);
    return () => window.clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isOpen, csvText, csvMode, csvTab]);

  if (!isOpen) return null;

  const readAndStageFile = (file: File) => {
    const isCsvType =
      file.name.toLowerCase().endsWith('.csv') ||
      file.type === 'text/csv' ||
      file.type === 'application/vnd.ms-excel';
    if (!isCsvType) {
      setCsvError('Unsupported file type. Please upload a .csv file (text/csv).');
      return;
    }
    if (file.size > 2 * 1024 * 1024) {
      setCsvError('File exceeds maximum size of 2MB');
      return;
    }
    setCsvFile(file);
    setCsvError(null);
    const parsePromise = new Promise<QuestionDraft[]>((resolve) => {
      const reader = new FileReader();
      reader.onload = (event) => {
        const resolved = applyCsvImport(String(event.target?.result || ''), 'csv:file', true);
        resolve(resolved);
      };
      reader.onerror = () => {
        setCsvError('Failed to read CSV file');
        resolve(questionsRef.current);
      };
      reader.readAsText(file);
    }).finally(() => {
      if (inFlightFileParseRef.current === parsePromise) {
        inFlightFileParseRef.current = null;
      }
    });
    inFlightFileParseRef.current = parsePromise;
  };

  const handleFileDrop = (e: React.DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    setIsDragging(false);
    if (e.dataTransfer.files && e.dataTransfer.files[0]) {
      readAndStageFile(e.dataTransfer.files[0]);
    }
  };

  const handleFileInputChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    if (e.target.files && e.target.files[0]) {
      readAndStageFile(e.target.files[0]);
    }
  };

  const handleConfirmClearCsv = () => {
    if (!pendingCsvClear) return;
    lastParsedPasteTextRef.current = '';
    dispatchQuestions({ type: 'REMOVE_CSV_SOURCE', source: pendingCsvClear });
    setPendingCsvClear(null);
    setParsedRows([]);
    setDetectedMapping([]);
    setUsedPositionalFallback(false);
    toast.info('CSV questions removed', 'Manually added questions were preserved.');
  };

  // Draft Save Handler
  const handleSaveDraft = async () => {
    if (isSubmittingRef.current || saveExamMutation.isPending) return;
    if (!title.trim()) {
      setTouched((prev) => ({ ...prev, title: true }));
      setCurrentStep(1);
      setTimeout(() => {
        document.getElementById('exam-wizard-title')?.focus();
      }, 50);
      return;
    }
    isSubmittingRef.current = true;
    setIsResolvingPublish(true);
    const resolvedQuestions = await resolveFinalQuestions();
    saveExamMutation.mutate({ isPublished: false, resolvedQuestions });
  };

  // Publish Check & Modal Trigger
  const handlePublishClick = async () => {
    if (isSubmittingRef.current || saveExamMutation.isPending) return;
    isSubmittingRef.current = true;
    setIsResolvingPublish(true);

    const resolvedQuestions = await resolveFinalQuestions();
    const errs1 = getStep1Errors();
    const errs2 = getStep2Errors();

    const groups: StepErrorGroup[] = [];

    if (Object.keys(errs1).length > 0) {
      const list: StepIssue[] = [];
      if (errs1.title) {
        list.push({ field: 'Title', message: errs1.title, targetId: 'exam-wizard-title', step: 1 });
      }
      if (errs1.description) {
        list.push({
          field: 'Syllabus & Instructions',
          message: errs1.description,
          targetId: 'exam-wizard-description',
          step: 1,
        });
      }
      if (errs1.durationMinutes) {
        list.push({
          field: 'Duration',
          message: errs1.durationMinutes,
          targetId: 'exam-wizard-duration',
          step: 1,
        });
      }
      groups.push({ step: 1, stepName: 'Step 1: Exam Details', errors: list });
    }

    if (Object.keys(errs2).length > 0) {
      const list: StepIssue[] = [];
      if (errs2.startWindow) {
        list.push({
          field: 'Start Window',
          message: errs2.startWindow,
          targetId: 'exam-wizard-start-window',
          step: 2,
        });
      }
      if (errs2.endWindow) {
        list.push({
          field: 'End Window',
          message: errs2.endWindow,
          targetId: 'exam-wizard-end-window',
          step: 2,
        });
      }
      if (errs2.minTrustScore) {
        list.push({
          field: 'Trust Score',
          message: errs2.minTrustScore,
          targetId: 'exam-wizard-trust-score',
          step: 2,
        });
      }
      groups.push({ step: 2, stepName: 'Step 2: Windows & Threshold', errors: list });
    }

    if (resolvedQuestions.length < 1) {
      groups.push({
        step: 3,
        stepName: 'Step 3: Questions & CSV',
        errors: [
          {
            field: 'Curated Questions',
            message: `Curated Questions: ${resolvedQuestions.length} staged. Add at least 1`,
            targetId: 'exam-wizard-new-qtext',
            step: 3,
          },
        ],
      });
    }

    if (groups.length > 0) {
      isSubmittingRef.current = false;
      setIsResolvingPublish(false);
      setTouched({
        title: true,
        description: true,
        durationMinutes: true,
        startWindow: true,
        endWindow: true,
        minTrustScore: true,
        questions: true,
      });
      setPublishErrors(groups);
      setShowPublishModal(true);
      return;
    }

    saveExamMutation.mutate({ isPublished: true, resolvedQuestions });
  };

  const jumpToField = (step: 1 | 2 | 3, targetId: string) => {
    setShowPublishModal(false);
    if (targetId === 'exam-wizard-new-qtext') {
      setCsvMode(false);
    }
    setCurrentStep(step);
    setTimeout(() => {
      const elem = document.getElementById(targetId);
      if (elem) {
        elem.focus();
        elem.scrollIntoView({ behavior: 'smooth', block: 'center' });
      }
    }, 100);
  };

  // Live "Danger Zone" Calculations based on minTrustScore
  const maxTabSwitchesBeforeTermination = Math.max(1, Math.floor((100 - minTrustScore) / 15));
  const maxDevToolsBeforeTermination = Math.max(0, Math.floor((100 - minTrustScore) / 50));
  const maxNoFaceBeforeTermination = Math.max(1, Math.floor((100 - minTrustScore) / 20));

  const handleSafeClose = () => {
    const isDirty = Boolean(title.trim() || description.trim() || questions.length > 0);
    if (isDirty) {
      setShowDiscardModal(true);
    } else {
      onClose();
    }
  };

  return (
    <>
      <Modal
        isOpen={isOpen}
        onClose={handleSafeClose}
        size="xl"
        className="max-w-3xl"
        bodyClassName="p-0"
        showCloseButton={false}
        header={
          <div className="p-5 sm:p-6 pb-0">
            {/* Wizard Header + Stepper Progress */}
            <div className="flex items-center justify-between border-b border-border pb-4">
              <div>
                <h3 className="text-lg font-bold text-foreground flex items-center gap-2">
                  <Sparkles className="w-5 h-5 text-brand" />
                  <span>{editingExam ? 'Modify Assessment Specification' : 'Architect New Examination'}</span>
                </h3>
                <p className="text-xs font-mono text-muted-foreground">
                  Multi-step configuration wizard with live threshold integrity bounds
                </p>
              </div>
              <button
                type="button"
                onClick={handleSafeClose}
                className="p-1.5 rounded-lg text-muted-foreground hover:text-foreground hover:bg-muted transition-colors cursor-pointer"
                aria-label="Close modal"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {/* Animated Stepper Tabs */}
            <div className="grid grid-cols-3 gap-2 border-b border-border py-3 font-mono text-xs">
              {[
                { step: 1, label: '1. Exam Details', isValid: isStep1Valid },
                { step: 2, label: '2. Windows & Threshold', isValid: isStep2Valid },
                { step: 3, label: '3. Questions & CSV', isValid: isStep3Valid },
              ].map((s) => (
                <button
                  key={s.step}
                  type="button"
                  onClick={() => handleStepClick(s.step as 1 | 2 | 3)}
                  className={`rounded-xl py-2 px-3 text-center transition-all cursor-pointer ${
                    currentStep === s.step
                      ? 'bg-brand text-white font-medium shadow-sm'
                      : currentStep > s.step && s.isValid
                      ? 'bg-emerald-500/15 text-emerald-600 dark:text-emerald-400 font-medium border border-emerald-500/30'
                      : 'bg-surface-elevated text-muted-foreground border border-border hover:text-foreground'
                  }`}
                >
                  {s.label}
                </button>
              ))}
            </div>
          </div>
        }
        footer={
          <div className="flex flex-wrap items-center justify-between gap-3 w-full">
            <div>
              {currentStep > 1 && (
                <NeonButton
                  variant="ghost"
                  size="sm"
                  leftIcon={<ArrowLeft className="w-4 h-4" />}
                  onClick={() => setCurrentStep((c) => (c - 1) as 1 | 2 | 3)}
                >
                  Back
                </NeonButton>
              )}
            </div>

            <div className="flex items-center gap-2">
              <NeonButton
                variant="secondary"
                size="sm"
                leftIcon={<Save className="w-4 h-4" />}
                isLoading={isResolvingPublish || saveExamMutation.isPending}
                disabled={isResolvingPublish || saveExamMutation.isPending}
                onClick={handleSaveDraft}
              >
                Save as draft
              </NeonButton>

              {currentStep < 3 ? (
                <NeonButton
                  variant="primary"
                  size="sm"
                  rightIcon={<ArrowRight className="w-4 h-4" />}
                  onClick={handleContinue}
                >
                  Continue
                </NeonButton>
              ) : (
                <NeonButton
                  variant="success"
                  size="md"
                  isLoading={isResolvingPublish || saveExamMutation.isPending}
                  disabled={isResolvingPublish || saveExamMutation.isPending}
                  leftIcon={<CheckCircle2 className="w-4 h-4" />}
                  onClick={handlePublishClick}
                >
                  {editingExam ? 'Save & Deploy Specifications' : 'Publish & Finalize Assessment'}
                </NeonButton>
              )}
            </div>
          </div>
        }
      >
        {/* Wizard Step Body */}
        <div className="flex-1 overflow-y-auto px-5 sm:px-6 py-5 space-y-5 scrollbar-thin">
          {/* ================================================================ */}
          {/* STEP 1: EXAM DETAILS */}
          {/* ================================================================ */}
          {currentStep === 1 && (
            <motion.div
              initial={{ opacity: 0, x: 10 }}
              animate={{ opacity: 1, x: 0 }}
              className="space-y-4"
            >
              <div>
                <label
                  htmlFor="exam-wizard-title"
                  className="block text-xs font-mono text-foreground font-semibold mb-1"
                >
                  EXAMINATION TITLE *
                </label>
                <input
                  id="exam-wizard-title"
                  type="text"
                  value={title}
                  onChange={(e) => setTitle(e.target.value)}
                  onBlur={() => setTouched((prev) => ({ ...prev, title: true }))}
                  aria-invalid={Boolean(touched.title && step1Errors.title)}
                  placeholder="e.g. CS-401: Distributed Database Systems & ACID Internals"
                  className={`w-full rounded-xl border bg-background p-3 text-sm text-foreground placeholder:text-muted-foreground focus:outline-none font-mono transition-colors ${
                    touched.title && step1Errors.title
                      ? 'border-rose-500 ring-1 ring-rose-500/40 focus:border-rose-500'
                      : 'border-border focus:border-brand focus:ring-1 focus:ring-brand'
                  }`}
                />
                {touched.title && step1Errors.title && (
                  <p className="text-xs font-mono text-rose-500 mt-1 flex items-center gap-1" role="alert">
                    <AlertCircle className="w-3.5 h-3.5 inline shrink-0" />
                    <span>{step1Errors.title}</span>
                  </p>
                )}
              </div>

              <div>
                <div className="flex items-center justify-between mb-1">
                  <label
                    htmlFor="exam-wizard-description"
                    className="block text-xs font-mono text-foreground font-semibold"
                  >
                    SYLLABUS & INSTRUCTIONS *
                  </label>
                  <span
                    className={`text-[10px] font-mono ${
                      description.trim().length >= 20 ? 'text-emerald-500' : 'text-muted-foreground'
                    }`}
                  >
                    {description.trim().length}/20 chars min
                  </span>
                </div>
                <textarea
                  id="exam-wizard-description"
                  value={description}
                  onChange={(e) => setDescription(e.target.value)}
                  onBlur={() => setTouched((prev) => ({ ...prev, description: true }))}
                  aria-invalid={Boolean(touched.description && step1Errors.description)}
                  rows={3}
                  placeholder="Comprehensive exam scope, proctoring guidelines, and allowed scratchpad policies..."
                  className={`w-full rounded-xl border bg-background p-3 text-xs text-foreground placeholder:text-muted-foreground focus:outline-none font-mono transition-colors ${
                    touched.description && step1Errors.description
                      ? 'border-rose-500 ring-1 ring-rose-500/40 focus:border-rose-500'
                      : 'border-border focus:border-brand focus:ring-1 focus:ring-brand'
                  }`}
                />
                {touched.description && step1Errors.description && (
                  <p className="text-xs font-mono text-rose-500 mt-1 flex items-center gap-1" role="alert">
                    <AlertCircle className="w-3.5 h-3.5 inline shrink-0" />
                    <span>{step1Errors.description}</span>
                  </p>
                )}
              </div>

              <div>
                <label
                  htmlFor="exam-wizard-duration"
                  className="block text-xs font-mono text-foreground font-semibold mb-1"
                >
                  DURATION (MINUTES) *
                </label>
                <QuantityStepperInput
                  id="exam-wizard-duration"
                  value={durationMinutes}
                  min={1}
                  max={600}
                  align="start"
                  widthClassName="max-w-[11rem]"
                  ariaLabel="Exam duration in minutes"
                  onChange={(val) => {
                    setDurationMinutes(val);
                    setTouched((prev) => ({ ...prev, durationMinutes: true }));
                  }}
                />
                {touched.durationMinutes && step1Errors.durationMinutes && (
                  <p className="text-xs font-mono text-rose-500 mt-1 flex items-center gap-1" role="alert">
                    <AlertCircle className="w-3.5 h-3.5 inline shrink-0" />
                    <span>{step1Errors.durationMinutes}</span>
                  </p>
                )}
              </div>
            </motion.div>
          )}

          {/* ================================================================ */}
          {/* STEP 2: SCHEDULE WINDOWS & THRESHOLD SLIDER */}
          {/* ================================================================ */}
          {currentStep === 2 && (
            <motion.div
              initial={{ opacity: 0, x: 10 }}
              animate={{ opacity: 1, x: 0 }}
              className="space-y-5"
            >
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label
                    htmlFor="exam-wizard-start-window"
                    className="block text-xs font-mono text-foreground font-semibold mb-1"
                  >
                    START WINDOW (CANDIDATES MAY ENTER) *
                  </label>
                  <input
                    id="exam-wizard-start-window"
                    type="datetime-local"
                    value={startWindow}
                    onChange={(e) => setStartWindow(e.target.value)}
                    onBlur={() => setTouched((prev) => ({ ...prev, startWindow: true }))}
                    aria-invalid={Boolean(touched.startWindow && step2Errors.startWindow)}
                    className={`w-full rounded-xl border bg-background p-3 text-xs text-foreground focus:outline-none font-mono transition-colors ${
                      touched.startWindow && step2Errors.startWindow
                        ? 'border-rose-500 ring-1 ring-rose-500/40 focus:border-rose-500'
                        : 'border-border focus:border-brand focus:ring-1 focus:ring-brand'
                    }`}
                  />
                  {touched.startWindow && step2Errors.startWindow && (
                    <p className="text-xs font-mono text-rose-500 mt-1 flex items-center gap-1" role="alert">
                      <AlertCircle className="w-3.5 h-3.5 inline shrink-0" />
                      <span>{step2Errors.startWindow}</span>
                    </p>
                  )}
                </div>

                <div>
                  <label
                    htmlFor="exam-wizard-end-window"
                    className="block text-xs font-mono text-foreground font-semibold mb-1"
                  >
                    END WINDOW (SESSION CUTOFF) *
                  </label>
                  <input
                    id="exam-wizard-end-window"
                    type="datetime-local"
                    value={endWindow}
                    onChange={(e) => setEndWindow(e.target.value)}
                    onBlur={() => setTouched((prev) => ({ ...prev, endWindow: true }))}
                    aria-invalid={Boolean(touched.endWindow && step2Errors.endWindow)}
                    className={`w-full rounded-xl border bg-background p-3 text-xs text-foreground focus:outline-none font-mono transition-colors ${
                      touched.endWindow && step2Errors.endWindow
                        ? 'border-rose-500 ring-1 ring-rose-500/40 focus:border-rose-500'
                        : 'border-border focus:border-brand focus:ring-1 focus:ring-brand'
                    }`}
                  />
                  {touched.endWindow && step2Errors.endWindow && (
                    <p className="text-xs font-mono text-rose-500 mt-1 flex items-center gap-1" role="alert">
                      <AlertCircle className="w-3.5 h-3.5 inline shrink-0" />
                      <span>{step2Errors.endWindow}</span>
                    </p>
                  )}
                </div>
              </div>

              {/* Threshold Slider with Live Danger Zone Preview */}
              <div className="rounded-2xl border border-border bg-surface-elevated/70 p-5 space-y-4">
                <div className="flex items-center justify-between">
                  <div>
                    <h4 className="text-sm font-bold text-foreground flex items-center gap-2">
                      <ShieldAlert className="w-4 h-4 text-rose-500" />
                      <span>Minimum Authoritative Trust Score: {minTrustScore}% *</span>
                    </h4>
                    <p className="text-xs text-muted-foreground">
                      Crossing below this score triggers instant termination via{' '}
                      <code className="text-rose-500 font-mono">trg_after_violation_insert</code>.
                    </p>
                  </div>
                  <span className="font-mono text-xl font-extrabold text-rose-500 tabular-nums">
                    {minTrustScore}%
                  </span>
                </div>

                <input
                  id="exam-wizard-trust-score"
                  type="range"
                  min={30}
                  max={85}
                  step={5}
                  value={minTrustScore}
                  onChange={(e) => setMinTrustScore(Number(e.target.value))}
                  className="w-full accent-rose-500 h-2 bg-muted rounded-lg cursor-pointer"
                />

                {/* Live "Danger Zone" Visualizer */}
                <div className="space-y-2">
                  <div className="flex items-center justify-between text-[11px] font-mono">
                    <span className="text-rose-500 font-semibold">
                      Danger Zone: 0% to {minTrustScore - 1}% (Auto-Disqualification)
                    </span>
                    <span className="text-emerald-500 font-semibold">
                      Safe Zone: {minTrustScore}% to 100%
                    </span>
                  </div>

                  <div className="h-4 w-full rounded-full bg-muted overflow-hidden flex shadow-inner">
                    <div
                      style={{ width: `${minTrustScore}%` }}
                      className="bg-gradient-to-r from-rose-600 to-rose-500 flex items-center justify-center text-[9px] font-mono font-bold text-white"
                    >
                      TERMINATE
                    </div>
                    <div
                      style={{ width: `${100 - minTrustScore}%` }}
                      className="bg-gradient-to-r from-amber-500 to-emerald-500 flex items-center justify-center text-[9px] font-mono font-bold text-white"
                    >
                      SAFE
                    </div>
                  </div>
                </div>

                {/* Live Simulation Infraction Calculation */}
                <div className="rounded-xl border border-border bg-background/70 p-3 text-xs font-mono space-y-1 text-muted-foreground">
                  <p className="text-brand font-bold">Rule Calibration Consequences:</p>
                  <p>
                    • A candidate is disqualified after{' '}
                    <strong className="text-foreground">{maxTabSwitchesBeforeTermination + 1}</strong> Tab Switches (-15 pts each).
                  </p>
                  <p>
                    • A candidate is disqualified after{' '}
                    <strong className="text-foreground">{maxNoFaceBeforeTermination + 1}</strong> No-Face incidents (-20 pts each).
                  </p>
                  <p>
                    • A candidate is disqualified after{' '}
                    <strong className="text-foreground">{maxDevToolsBeforeTermination + 1}</strong> DevTools Inspection (-50 pts each).
                  </p>
                </div>
              </div>

              {/* Max Extra Time Configuration */}
              <div className="rounded-2xl border border-border bg-surface-elevated/70 p-5 space-y-3">
                <div className="flex items-center justify-between">
                  <div>
                    <h4 className="text-sm font-bold text-foreground flex items-center gap-2">
                      <Clock className="w-4 h-4 text-brand" />
                      <span>Max Extra Time Allowed (Minutes)</span>
                    </h4>
                    <p className="text-xs text-muted-foreground">
                      Maximum extra duration students can request when their exam time expires. Set to 0 to disable extensions.
                    </p>
                  </div>
                  <span className="font-mono text-xl font-extrabold text-brand tabular-nums">
                    {maxExtensionMins === 0 ? 'Disabled' : `${maxExtensionMins}m`}
                  </span>
                </div>

                <div className="flex flex-wrap items-center gap-2 pt-1">
                  {[0, 15, 30, 60].map((preset) => (
                    <button
                      key={preset}
                      type="button"
                      onClick={() => {
                        setMaxExtensionMins(preset);
                        setTouched((prev) => ({ ...prev, maxExtensionMins: true }));
                      }}
                      className={`px-3 py-1.5 rounded-lg text-xs font-mono font-medium transition-colors ${
                        maxExtensionMins === preset
                          ? 'bg-brand text-brand-foreground shadow-sm'
                          : 'bg-muted/60 text-muted-foreground hover:bg-muted hover:text-foreground'
                      }`}
                    >
                      {preset === 0 ? '0m (Disabled)' : `${preset}m`}
                    </button>
                  ))}
                  <div className="flex items-center gap-2 ml-auto">
                    <span className="text-xs font-mono text-muted-foreground">Custom:</span>
                    <QuantityStepperInput
                      id="exam-wizard-max-extension"
                      value={maxExtensionMins}
                      min={0}
                      max={120}
                      size="sm"
                      widthClassName="max-w-[7.5rem]"
                      ariaLabel="Custom maximum extra time in minutes"
                      onChange={(val) => {
                        setMaxExtensionMins(val);
                        setTouched((prev) => ({ ...prev, maxExtensionMins: true }));
                      }}
                    />
                  </div>
                </div>
                {touched.maxExtensionMins && step2Errors.maxExtensionMins && (
                  <p className="text-xs font-mono text-rose-500 mt-1 flex items-center gap-1" role="alert">
                    <AlertCircle className="w-3.5 h-3.5 inline shrink-0" />
                    <span>{step2Errors.maxExtensionMins}</span>
                  </p>
                )}
              </div>

              {/* Anti-Cheat Paper Randomization Toggles */}
              <div className="pt-4 border-t border-border space-y-3">
                <div>
                  <label className="block text-xs font-mono font-bold text-foreground">
                    Anti-Cheat Paper Randomization
                  </label>
                  <p className="text-[11px] font-mono text-muted-foreground">
                    Every candidate receives a cryptographically unique paper permutation.
                  </p>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <label className="flex items-center gap-2 p-3 rounded-xl border border-border bg-surface-elevated cursor-pointer hover:border-brand/40 transition-colors">
                    <input
                      type="checkbox"
                      data-testid="wizard-shuffle-questions"
                      checked={shuffleQuestions}
                      onChange={(e) => setShuffleQuestions(e.target.checked)}
                      className="w-4 h-4 rounded text-brand focus:ring-brand accent-brand cursor-pointer"
                    />
                    <div className="text-xs font-mono">
                      <span className="font-bold text-foreground block">Shuffle Questions</span>
                      <span className="text-[10px] text-muted-foreground">Randomize question order per student</span>
                    </div>
                  </label>

                  <label className="flex items-center gap-2 p-3 rounded-xl border border-border bg-surface-elevated cursor-pointer hover:border-brand/40 transition-colors">
                    <input
                      type="checkbox"
                      data-testid="wizard-shuffle-options"
                      checked={shuffleOptions}
                      onChange={(e) => setShuffleOptions(e.target.checked)}
                      className="w-4 h-4 rounded text-brand focus:ring-brand accent-brand cursor-pointer"
                    />
                    <div className="text-xs font-mono">
                      <span className="font-bold text-foreground block">Shuffle Options</span>
                      <span className="text-[10px] text-muted-foreground">Randomize options A, B, C, D per question</span>
                    </div>
                  </label>

                  <label className="flex items-center gap-2 p-3 rounded-xl border border-border bg-surface-elevated cursor-pointer hover:border-brand/40 transition-colors">
                    <input
                      type="checkbox"
                      data-testid="wizard-record-video"
                      checked={recordVideo}
                      onChange={(e) => setRecordVideo(e.target.checked)}
                      className="w-4 h-4 rounded text-brand focus:ring-brand accent-brand cursor-pointer"
                    />
                    <div className="text-xs font-mono">
                      <span className="font-bold text-foreground block">Record Video Feed</span>
                      <span className="text-[10px] text-muted-foreground">Record candidate webcam for staff review (default ON)</span>
                    </div>
                  </label>

                  <label className="flex items-center gap-2 p-3 rounded-xl border border-border bg-surface-elevated cursor-pointer hover:border-brand/40 transition-colors">
                    <input
                      type="checkbox"
                      data-testid="wizard-record-audio"
                      checked={recordAudio}
                      onChange={(e) => setRecordAudio(e.target.checked)}
                      className="w-4 h-4 rounded text-brand focus:ring-brand accent-brand cursor-pointer"
                    />
                    <div className="text-xs font-mono">
                      <span className="font-bold text-foreground block">Record Audio Stream</span>
                      <span className="text-[10px] text-muted-foreground">Include microphone audio in recording (default OFF)</span>
                    </div>
                  </label>
                </div>

                <StrictProctoringSettingsPanel
                  value={strictProctoring}
                  questionCount={questions.length || 1}
                  onChange={setStrictProctoring}
                />
              </div>
            </motion.div>
          )}

          {/* ================================================================ */}
          {/* STEP 3: QUESTIONS & BULK CSV IMPORT */}
          {/* ================================================================ */}
          {currentStep === 3 && (
            <motion.div
              initial={{ opacity: 0, x: 10 }}
              animate={{ opacity: 1, x: 0 }}
              className="space-y-4"
            >
              <div className="flex items-center justify-between">
                <div>
                  <h4 className="text-sm font-bold text-foreground flex items-center gap-2">
                    <FileText className="w-4 h-4 text-brand" />
                    <span>Curated Questions ({questions.length} Staged)</span>
                  </h4>
                  <p className="text-xs text-muted-foreground">
                    Draft questions manually or bulk-import via CSV
                  </p>
                </div>

                <div className="flex items-center gap-2">
                  <NeonButton
                    variant="secondary"
                    size="sm"
                    leftIcon={<FileSpreadsheet className="w-4 h-4" />}
                    onClick={() => {
                      setCsvMode(!csvMode);
                      setCsvError(null);
                      setCsvNotice(null);
                    }}
                  >
                    {csvMode ? 'Back to Manual Form' : 'Bulk CSV Import'}
                  </NeonButton>
                </div>
              </div>

              {csvNotice && !csvMode && (
                <div className="p-3 rounded-xl border border-amber-500/30 bg-amber-500/10 text-amber-600 dark:text-amber-400 text-xs font-mono flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <AlertCircle className="w-4 h-4 shrink-0" />
                    <span>{csvNotice}</span>
                  </div>
                  <button
                    type="button"
                    onClick={() => setCsvNotice(null)}
                    className="text-xs underline hover:no-underline cursor-pointer"
                  >
                    Dismiss
                  </button>
                </div>
              )}

              {/* BULK CSV IMPORT PANEL */}
              {csvMode ? (
                <div className="rounded-2xl border border-border bg-surface-elevated p-4 space-y-4 font-mono text-xs">
                  {/* CSV Sub-Tabs & Template Link */}
                  <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border pb-3">
                    <div className="flex items-center gap-2 bg-background p-1 rounded-xl border border-border">
                      <button
                        type="button"
                        onClick={() => {
                          setCsvTab('paste');
                          setParsedRows([]);
                          setCsvError(null);
                        }}
                        className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition-all cursor-pointer ${
                          csvTab === 'paste'
                            ? 'bg-brand text-white shadow-xs'
                            : 'text-muted-foreground hover:text-foreground'
                        }`}
                      >
                        PASTE CSV DATA
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setCsvTab('upload');
                          setParsedRows([]);
                          setCsvError(null);
                        }}
                        className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition-all cursor-pointer ${
                          csvTab === 'upload'
                            ? 'bg-brand text-white shadow-xs'
                            : 'text-muted-foreground hover:text-foreground'
                        }`}
                      >
                        UPLOAD CSV FILE
                      </button>
                    </div>

                    <div className="flex items-center gap-3">
                      {csvTab === 'paste' && (
                        <button
                          type="button"
                          onClick={() => {
                            skipNextDebounceRef.current = true;
                            setCsvText(CSV_TEMPLATE_CONTENT);
                            applyCsvImport(CSV_TEMPLATE_CONTENT, 'csv:paste', true);
                          }}
                          className="text-[11px] text-brand hover:underline cursor-pointer flex items-center gap-1 font-semibold"
                        >
                          <Sparkles className="w-3 h-3" />
                          <span>Insert Example CSV</span>
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={handleDownloadTemplate}
                        className="text-[11px] text-muted-foreground hover:text-brand hover:underline cursor-pointer flex items-center gap-1"
                      >
                        <Download className="w-3 h-3" />
                        <span>Download template</span>
                      </button>
                    </div>
                  </div>

                  {/* TAB 1: PASTE CSV */}
                  {csvTab === 'paste' && (
                    <div className="space-y-3">
                      <textarea
                        value={csvText}
                        onChange={(e) => setCsvText(e.target.value)}
                        onPaste={(e) => {
                          const pasted = e.clipboardData.getData('text');
                          if (pasted.trim()) {
                            skipNextDebounceRef.current = true;
                            const nextVal = pasted;
                            setCsvText(nextVal);
                            applyCsvImport(nextVal, 'csv:paste', true);
                            e.preventDefault();
                          } else if (questions.some((q) => q.source === 'csv:paste')) {
                            setPendingCsvClear('csv:paste');
                          }
                        }}
                        rows={5}
                        placeholder={`Paste or type CSV here (auto-stages valid rows):\nquestion_text,option_a,option_b,option_c,option_d,correct_option,marks\n"What is ACID atomicity?","All operations succeed or all fail","Automatic concurrency","Any database engine","Asynchronous replication","A",2`}
                        className="w-full rounded-xl border border-border bg-background p-3 text-xs text-foreground placeholder:text-muted-foreground focus:border-brand focus:ring-1 focus:ring-brand focus:outline-none"
                      />
                    </div>
                  )}

                  {/* TAB 2: UPLOAD CSV FILE */}
                  {csvTab === 'upload' && (
                    <div className="space-y-3">
                      <div
                        onDragOver={(e) => {
                          e.preventDefault();
                          setIsDragging(true);
                        }}
                        onDragLeave={() => setIsDragging(false)}
                        onDrop={handleFileDrop}
                        className={`rounded-2xl border-2 border-dashed p-6 text-center transition-all ${
                          isDragging
                            ? 'border-brand bg-brand/10'
                            : 'border-border bg-background/50 hover:border-brand/40'
                        }`}
                      >
                        <Upload className="w-8 h-8 text-brand mx-auto mb-2 opacity-80" />
                        <p className="text-sm font-semibold text-foreground mb-1">
                          Drag and drop your .csv file here
                        </p>
                        <p className="text-[11px] text-muted-foreground mb-3">
                          Supports comma, semicolon, or tab delimiters (auto-stages on select, max 2MB)
                        </p>

                        <input
                          ref={fileInputRef}
                          type="file"
                          accept=".csv,text/csv"
                          onChange={handleFileInputChange}
                          className="hidden"
                        />

                        <NeonButton
                          variant="secondary"
                          size="sm"
                          onClick={() => fileInputRef.current?.click()}
                        >
                          Choose .csv file from your computer
                        </NeonButton>

                        {csvFile && (
                          <div className="mt-3 text-xs font-mono text-emerald-500 font-semibold flex items-center justify-center gap-1.5">
                            <CheckCircle2 className="w-3.5 h-3.5" />
                            <span>
                              {csvFile.name} ({(csvFile.size / 1024).toFixed(1)} KB)
                            </span>
                          </div>
                        )}
                      </div>
                    </div>
                  )}

                  {/* CONFIRMATION WHEN CLEARING STAGED CSV */}
                  {pendingCsvClear && (
                    <div className="p-3 rounded-xl border border-amber-500/40 bg-amber-500/10 text-xs font-mono flex flex-wrap items-center justify-between gap-2">
                      <div className="flex items-center gap-2 text-amber-600 dark:text-amber-400">
                        <AlertCircle className="w-4 h-4 shrink-0" />
                        <span>
                          Remove {questions.filter((q) => q.source === pendingCsvClear).length} CSV-staged{' '}
                          {questions.filter((q) => q.source === pendingCsvClear).length === 1
                            ? 'question'
                            : 'questions'}
                          ? Manual questions will be kept.
                        </span>
                      </div>
                      <div className="flex items-center gap-2">
                        <NeonButton
                          variant="ghost"
                          size="sm"
                          onClick={() => setPendingCsvClear(null)}
                        >
                          Keep Them
                        </NeonButton>
                        <NeonButton
                          variant="danger"
                          size="sm"
                          onClick={handleConfirmClearCsv}
                        >
                          Remove CSV Questions
                        </NeonButton>
                      </div>
                    </div>
                  )}

                  {/* CSV ERROR MESSAGE */}
                  {csvError && (
                    <div
                      role="alert"
                      className="p-3 rounded-xl border border-rose-500/30 bg-rose-500/10 text-rose-500 text-xs space-y-2"
                    >
                      <div className="flex items-start gap-2">
                        <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                        <span>{csvError}</span>
                      </div>
                      <div className="flex flex-wrap items-center gap-3 pl-6 text-[11px]">
                        <button
                          type="button"
                          onClick={handleDownloadTemplate}
                          className="underline hover:no-underline font-semibold cursor-pointer"
                        >
                          Download template
                        </button>
                        {csvTab === 'paste' && (
                          <button
                            type="button"
                            onClick={() => {
                              skipNextDebounceRef.current = true;
                              setCsvText(CSV_TEMPLATE_CONTENT);
                              applyCsvImport(CSV_TEMPLATE_CONTENT, 'csv:paste', true);
                            }}
                            className="underline hover:no-underline font-semibold cursor-pointer"
                          >
                            Insert Example CSV
                          </button>
                        )}
                      </div>
                    </div>
                  )}

                  {/* LIVE STATUS PANEL & SCREEN READER SUMMARY */}
                  <div className="sr-only" aria-live="polite">
                    {questions.length} {questions.length === 1 ? 'question' : 'questions'} staged
                  </div>

                  {/* CSV PREVIEW TABLE */}
                  {parsedRows.length > 0 && (
                    <div className="space-y-3">
                      {usedPositionalFallback && (
                        <div className="p-2.5 rounded-xl border border-amber-500/30 bg-amber-500/10 text-amber-600 dark:text-amber-400 text-[11px] font-mono flex items-center gap-2">
                          <AlertCircle className="w-3.5 h-3.5 shrink-0" />
                          <span>
                            Positional column mapping used (no recognized header row): Question, A, B, C, D, Answer
                          </span>
                        </div>
                      )}

                      {detectedMapping.length > 0 && (
                        <div className="flex flex-wrap items-center gap-1.5 text-[11px] font-mono text-muted-foreground">
                          <span className="font-semibold text-foreground">Detected columns:</span>
                          {detectedMapping.map((m) => (
                            <span
                              key={m.field}
                              className="px-2 py-0.5 rounded-md bg-background border border-border text-foreground"
                            >
                              {m.header} → {m.field}
                            </span>
                          ))}
                        </div>
                      )}

                      {/* Live Metrics Grid */}
                      {(() => {
                        const validCount = parsedRows.filter((r) => r.isValid).length;
                        const invalidCount = parsedRows.filter((r) => !r.isValid && !r.isDuplicate).length;
                        const duplicateCount = parsedRows.filter((r) => r.isDuplicate).length;
                        return (
                          <div className="space-y-2">
                            <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-2 text-center font-mono">
                              <div className="rounded-lg bg-background border border-border p-2">
                                <div className="text-[10px] text-muted-foreground uppercase">Rows Detected</div>
                                <div className="text-sm font-bold text-foreground tabular-nums">{parsedRows.length}</div>
                              </div>
                              <div className="rounded-lg bg-background border border-border p-2">
                                <div className="text-[10px] text-muted-foreground uppercase">Parsed</div>
                                <div className="text-sm font-bold text-foreground tabular-nums">{parsedRows.length}</div>
                              </div>
                              <div className="rounded-lg bg-background border border-border p-2">
                                <div className="text-[10px] text-muted-foreground uppercase">Valid</div>
                                <div className="text-sm font-bold text-emerald-500 tabular-nums">{validCount}</div>
                              </div>
                              <div className="rounded-lg bg-background border border-border p-2">
                                <div className="text-[10px] text-muted-foreground uppercase">Invalid</div>
                                <div className="text-sm font-bold text-rose-500 tabular-nums">{invalidCount}</div>
                              </div>
                              <div className="rounded-lg bg-background border border-border p-2">
                                <div className="text-[10px] text-muted-foreground uppercase">Duplicates</div>
                                <div className="text-sm font-bold text-amber-500 tabular-nums">{duplicateCount}</div>
                              </div>
                              <div className="rounded-lg bg-background border border-border p-2">
                                <div className="text-[10px] text-muted-foreground uppercase">Total Staged</div>
                                <div className="text-sm font-bold text-brand tabular-nums">{questions.length}</div>
                              </div>
                            </div>

                            {/* Summary Strip */}
                            <div className="flex flex-wrap items-center justify-between gap-2 p-3 rounded-xl bg-background border border-border">
                              <div className="flex flex-col gap-0.5 font-mono text-xs">
                                {invalidCount === 0 && duplicateCount === 0 ? (
                                  <span className="text-emerald-500 font-semibold flex items-center gap-1">
                                    <CheckCircle2 className="w-4 h-4 shrink-0" />
                                    <span>{validCount} valid, 0 invalid, 0 duplicates — automatically staged</span>
                                  </span>
                                ) : (
                                  <span className="text-amber-500 font-semibold flex items-center gap-1">
                                    <AlertCircle className="w-4 h-4 shrink-0" />
                                    <span>
                                      {validCount} valid, {invalidCount} invalid, {duplicateCount} duplicate{duplicateCount === 1 ? '' : 's'} — valid rows automatically staged
                                    </span>
                                  </span>
                                )}
                                <span className="text-[11px] text-muted-foreground">
                                  Staged {validCount} {validCount === 1 ? 'question' : 'questions'} automatically
                                </span>
                              </div>

                              <div className="flex items-center gap-2">
                                <NeonButton
                                  variant="ghost"
                                  size="sm"
                                  onClick={() => {
                                    setCsvMode(false);
                                    setParsedRows([]);
                                  }}
                                >
                                  Done
                                </NeonButton>
                              </div>
                            </div>
                          </div>
                        );
                      })()}

                      {/* Scrollable Table */}
                      <div className="max-h-60 overflow-y-auto rounded-xl border border-border overflow-x-auto scrollbar-thin">
                        <table className="w-full text-left text-xs font-mono">
                          <thead className="bg-surface sticky top-0 border-b border-border text-[11px] text-muted-foreground uppercase">
                            <tr>
                              <th className="p-2.5">#</th>
                              <th className="p-2.5">Question Prompt</th>
                              <th className="p-2.5">Option A</th>
                              <th className="p-2.5">Option B</th>
                              <th className="p-2.5">Option C</th>
                              <th className="p-2.5">Option D</th>
                              <th className="p-2.5">Correct Answer</th>
                              <th className="p-2.5">Marks</th>
                              <th className="p-2.5">Status</th>
                            </tr>
                          </thead>
                          <tbody className="divide-y divide-border/50">
                            {parsedRows.map((row) => {
                              const correctText =
                                row.correctOption === 'A'
                                  ? row.optionA
                                  : row.correctOption === 'B'
                                  ? row.optionB
                                  : row.correctOption === 'C'
                                  ? row.optionC
                                  : row.optionD;
                              return (
                                <tr
                                  key={row.rowNumber}
                                  className={row.isValid ? 'hover:bg-muted/40' : 'bg-rose-500/5 hover:bg-rose-500/10'}
                                >
                                  <td className="p-2.5 font-bold text-muted-foreground">{row.rowNumber}</td>
                                  <td className="p-2.5 max-w-[200px] truncate text-foreground" title={row.questionText}>
                                    {row.questionText || <span className="text-rose-500 italic">[Empty]</span>}
                                  </td>
                                  <td
                                    className={`p-2.5 max-w-[110px] truncate ${
                                      row.isValid && row.correctOption === 'A'
                                        ? 'text-emerald-500 font-semibold'
                                        : 'text-muted-foreground'
                                    }`}
                                    title={row.optionA}
                                  >
                                    {row.optionA || <span className="text-rose-500 italic">[Empty]</span>}
                                  </td>
                                  <td
                                    className={`p-2.5 max-w-[110px] truncate ${
                                      row.isValid && row.correctOption === 'B'
                                        ? 'text-emerald-500 font-semibold'
                                        : 'text-muted-foreground'
                                    }`}
                                    title={row.optionB}
                                  >
                                    {row.optionB || <span className="text-rose-500 italic">[Empty]</span>}
                                  </td>
                                  <td
                                    className={`p-2.5 max-w-[110px] truncate ${
                                      row.isValid && row.correctOption === 'C'
                                        ? 'text-emerald-500 font-semibold'
                                        : 'text-muted-foreground'
                                    }`}
                                    title={row.optionC}
                                  >
                                    {row.optionC}
                                  </td>
                                  <td
                                    className={`p-2.5 max-w-[110px] truncate ${
                                      row.isValid && row.correctOption === 'D'
                                        ? 'text-emerald-500 font-semibold'
                                        : 'text-muted-foreground'
                                    }`}
                                    title={row.optionD}
                                  >
                                    {row.optionD}
                                  </td>
                                  <td className="p-2.5 max-w-[150px] truncate">
                                    <span className="font-bold text-emerald-500 px-1.5 py-0.5 rounded bg-emerald-500/10 border border-emerald-500/20">
                                      {row.correctOption} · {correctText}
                                    </span>
                                  </td>
                                  <td className="p-2.5 text-muted-foreground">{row.marks}</td>
                                  <td className="p-2.5">
                                    {row.isValid ? (
                                      <span className="inline-flex items-center gap-1 text-[10px] text-emerald-500 font-semibold px-2 py-0.5 rounded-full bg-emerald-500/10 border border-emerald-500/30">
                                        <CheckCircle2 className="w-3 h-3" />
                                        Valid
                                      </span>
                                    ) : (
                                      <span
                                        className="inline-flex items-center gap-1 text-[10px] text-rose-500 font-semibold px-2 py-0.5 rounded-full bg-rose-500/10 border border-rose-500/30"
                                        title={row.errorReason}
                                      >
                                        <AlertCircle className="w-3 h-3" />
                                        {row.errorReason}
                                      </span>
                                    )}
                                  </td>
                                </tr>
                              );
                            })}
                          </tbody>
                        </table>
                      </div>
                    </div>
                  )}
                </div>
              ) : (
                /* MANUAL QUESTION ADD FORM */
                <div className="rounded-2xl border border-border bg-surface-elevated/70 p-4 space-y-3">
                  <input
                    id="exam-wizard-new-qtext"
                    type="text"
                    value={newQText}
                    onChange={(e) => setNewQText(e.target.value)}
                    placeholder="Question prompt..."
                    className="w-full rounded-xl border border-border bg-background p-2.5 text-xs text-foreground placeholder:text-muted-foreground focus:border-brand focus:ring-1 focus:ring-brand focus:outline-none font-mono"
                  />

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                    <input
                      type="text"
                      value={newOptA}
                      onChange={(e) => setNewOptA(e.target.value)}
                      placeholder="Option A *"
                      className="rounded-lg border border-border bg-background p-2 text-xs text-foreground placeholder:text-muted-foreground font-mono focus:border-brand focus:outline-none"
                    />
                    <input
                      type="text"
                      value={newOptB}
                      onChange={(e) => setNewOptB(e.target.value)}
                      placeholder="Option B *"
                      className="rounded-lg border border-border bg-background p-2 text-xs text-foreground placeholder:text-muted-foreground font-mono focus:border-brand focus:outline-none"
                    />
                    <input
                      type="text"
                      value={newOptC}
                      onChange={(e) => setNewOptC(e.target.value)}
                      placeholder="Option C"
                      className="rounded-lg border border-border bg-background p-2 text-xs text-foreground placeholder:text-muted-foreground font-mono focus:border-brand focus:outline-none"
                    />
                    <input
                      type="text"
                      value={newOptD}
                      onChange={(e) => setNewOptD(e.target.value)}
                      placeholder="Option D"
                      className="rounded-lg border border-border bg-background p-2 text-xs text-foreground placeholder:text-muted-foreground font-mono focus:border-brand focus:outline-none"
                    />
                  </div>

                  {newQError && (
                    <p className="text-xs font-mono text-rose-500 flex items-center gap-1">
                      <AlertCircle className="w-3.5 h-3.5" />
                      <span>{newQError}</span>
                    </p>
                  )}

                  <div className="flex items-center justify-between pt-1">
                    <div className="flex items-center gap-3 font-mono text-xs">
                      <span className="text-muted-foreground">Correct Option:</span>
                      {(['A', 'B', 'C', 'D'] as const).map((opt) => (
                        <label key={opt} className="flex items-center gap-1 cursor-pointer">
                          <input
                            type="radio"
                            name="correctOpt"
                            checked={newCorrect === opt}
                            onChange={() => setNewCorrect(opt)}
                            className="accent-brand"
                          />
                          <span className="text-foreground font-bold">{opt}</span>
                        </label>
                      ))}
                    </div>

                    <div className="flex items-center gap-2">
                      <span className="font-mono text-xs text-muted-foreground">Marks:</span>
                      <QuantityStepperInput
                        value={newMarks}
                        min={1}
                        max={20}
                        size="sm"
                        widthClassName="max-w-[7rem]"
                        ariaLabel="New question marks"
                        onChange={setNewMarks}
                      />
                      <NeonButton
                        variant="primary"
                        size="sm"
                        leftIcon={<Plus className="w-3.5 h-3.5" />}
                        onClick={handleAddQuestion}
                      >
                        {editingQuestionIdx !== null ? 'Save Edit' : 'Add'}
                      </NeonButton>
                    </div>
                  </div>
                </div>
              )}

              {/* STAGED QUESTIONS LIST */}
              {questions.length > 0 && (
                <div className="space-y-2 max-h-48 overflow-y-auto pr-1">
                  {questions.map((q, idx) => (
                    <div
                      key={idx}
                      className="flex items-center justify-between rounded-xl border border-border bg-surface-elevated p-3 text-xs font-mono"
                    >
                      <div className="min-w-0 flex-1 pr-3 truncate">
                        <span className="font-bold text-brand mr-2">Q{idx + 1}.</span>
                        <span className="text-foreground truncate">{q.questionText}</span>
                        <div className="text-[10px] text-muted-foreground">
                          Answer: <strong className="text-emerald-500">{q.correctOption}</strong> ({q.marks} pts)
                        </div>
                      </div>
                      <div className="flex items-center gap-1 shrink-0">
                        <button
                          type="button"
                          aria-label={`Edit question ${idx + 1}`}
                          onClick={() => {
                            setEditingQuestionIdx(idx);
                            setNewQText(q.questionText);
                            setNewOptA(q.optionA);
                            setNewOptB(q.optionB);
                            setNewOptC(q.optionC === 'N/A' ? '' : q.optionC);
                            setNewOptD(q.optionD === 'N/A' ? '' : q.optionD);
                            setNewCorrect(q.correctOption);
                            setNewMarks(q.marks);
                            setCsvMode(false);
                          }}
                          className="p-1 rounded text-muted-foreground hover:text-brand cursor-pointer"
                        >
                          <Pencil className="w-3.5 h-3.5" />
                        </button>
                        <button
                          type="button"
                          aria-label={`Delete question ${idx + 1}`}
                          onClick={() => {
                            if (editingQuestionIdx === idx) setEditingQuestionIdx(null);
                            dispatchQuestions({ type: 'REMOVE_AT', index: idx });
                          }}
                          className="p-1 rounded text-muted-foreground hover:text-rose-500 cursor-pointer"
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </motion.div>
          )}
        </div>
      </Modal>

      {/* "BEFORE YOU CAN PUBLISH" REVIEW MODAL */}
      <Modal
        isOpen={showPublishModal}
        onClose={() => setShowPublishModal(false)}
        size="lg"
        title={
          <div className="flex items-center gap-2.5">
            <div className="p-2 rounded-xl bg-rose-500/10 border border-rose-500/30 text-rose-500">
              <ShieldAlert className="w-5 h-5" />
            </div>
            <div>
              <h4 className="text-base font-bold text-foreground">Before you can publish</h4>
              <p className="text-xs font-mono text-muted-foreground">
                The following required specifications must be completed before deploying:
              </p>
            </div>
          </div>
        }
        footer={
          <div className="flex items-center justify-end gap-2 w-full">
            <NeonButton variant="secondary" size="sm" onClick={() => setShowPublishModal(false)}>
              Close
            </NeonButton>
            {publishErrors.length > 0 && publishErrors[0].errors.length > 0 && (
              <NeonButton
                variant="primary"
                size="sm"
                rightIcon={<ArrowRight className="w-4 h-4" />}
                onClick={() =>
                  jumpToField(
                    publishErrors[0].errors[0].step,
                    publishErrors[0].errors[0].targetId
                  )
                }
              >
                Fix First Issue
              </NeonButton>
            )}
          </div>
        }
      >
        <div className="space-y-4">
          {publishErrors.map((group) => (
            <div
              key={group.step}
              className="rounded-2xl border border-border bg-surface-elevated/70 p-4 space-y-2.5"
            >
              <h5 className="text-xs font-mono font-bold text-brand uppercase tracking-wider">
                {group.stepName}
              </h5>
              <div className="space-y-1.5">
                {group.errors.map((issue, idx) => (
                  <button
                    key={idx}
                    type="button"
                    onClick={() => jumpToField(issue.step, issue.targetId)}
                    className="w-full text-left p-2.5 rounded-xl border border-rose-500/30 bg-rose-500/5 hover:bg-rose-500/10 transition-colors flex items-center justify-between cursor-pointer group"
                  >
                    <div className="flex items-center gap-2 min-w-0 pr-2">
                      <AlertCircle className="w-4 h-4 text-rose-500 shrink-0" />
                      <span className="text-xs font-mono text-foreground">
                        <strong className="text-rose-500 mr-1.5">{issue.field}:</strong>
                        {issue.message}
                      </span>
                    </div>
                    <span className="text-[11px] font-mono text-brand group-hover:underline shrink-0 flex items-center gap-1">
                      Fix field <ArrowRight className="w-3 h-3" />
                    </span>
                  </button>
                ))}
              </div>
            </div>
          ))}
        </div>
      </Modal>

      {/* DISCARD CONFIRMATION MODAL */}
      <Modal
        isOpen={showDiscardModal}
        onClose={() => setShowDiscardModal(false)}
        size="sm"
        title={
          <div className="flex items-center gap-2.5">
            <div className="p-2 rounded-xl bg-amber-500/10 border border-amber-500/30 text-amber-500">
              <AlertCircle className="w-5 h-5" />
            </div>
            <div>
              <h4 className="text-base font-bold text-foreground">
                {questions.length > 0
                  ? `Discard ${questions.length} staged ${questions.length === 1 ? 'question' : 'questions'}?`
                  : 'Discard unsaved exam changes?'}
              </h4>
              <p className="text-xs font-mono text-muted-foreground">
                Closing now will discard your unsubmitted wizard changes.
              </p>
            </div>
          </div>
        }
        footer={
          <div className="flex items-center justify-end gap-2 w-full">
            <NeonButton variant="ghost" size="sm" onClick={() => setShowDiscardModal(false)}>
              Cancel
            </NeonButton>
            <NeonButton
              variant="danger"
              size="sm"
              onClick={() => {
                setShowDiscardModal(false);
                onClose();
              }}
            >
              Discard & Close
            </NeonButton>
          </div>
        }
      >
        <p className="text-xs font-mono text-muted-foreground">
          {questions.length > 0
            ? `You currently have ${questions.length} staged ${
                questions.length === 1 ? 'question' : 'questions'
              } in this examination blueprint. Choose Cancel to return with everything intact.`
            : 'You have unsaved details in this examination blueprint. Choose Cancel to keep editing.'}
        </p>
      </Modal>
    </>
  );
}
