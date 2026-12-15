import { useEffect, useRef, useCallback, useState } from 'react';
import { violationReporter, type SnapshotStatus } from '../proctoring/violationReporter';
import { mediaSession } from '../proctoring/mediaSession';
import { captureWebcamSnapshotAsync } from '../utils/faceDetector';
import { api } from '../lib/api';
import type { SessionStatus, ViolationCode } from '../types/domain';

export interface ViolationReportResponse {
  logId?: number;
  sessionId: number;
  code?: string;
  violationCode?: ViolationCode;
  violationLabel?: string;
  severity?: string;
  penaltyApplied?: number;
  trustScore: number;
  currentTrustScore?: number;
  trust_score?: number;
  minTrustScore: number;
  status: SessionStatus;
  sessionStatus?: SessionStatus;
  isTerminated?: boolean;
  isPending?: boolean;
  debounced?: boolean;
  ignored?: boolean;
  reason?: string;
  maxBehaviorWarnings?: number | null;
  max_behavior_warnings?: number | null;
  behaviorWarningCount?: number;
  behavior_warning_count?: number;
  terminationReason?: string | null;
  termination_reason?: string | null;
  warningText?: string | null;
  snapshotUrl?: string | null;
  snapshot_url?: string | null;
  snapshotStatus?: SnapshotStatus | null;
  snapshot_status?: SnapshotStatus | null;
  warning?: {
    warningId: number;
    sessionId: number;
    logId: number;
    violationCode: string;
    violationLabel?: string;
    message: string;
    penaltyPoints: number;
    trustScoreAfter: number;
    warningCount: number;
    issuedAt: string;
  };
}

interface UseProctoringOptions {
  sessionId: number;
  sessionStatus: SessionStatus;
  enabled?: boolean;
  isExamReady?: boolean;
  videoRef?: React.RefObject<HTMLVideoElement | null>;
  cameraActive?: boolean;
  onViolationRecorded?: (data: ViolationReportResponse) => void;
  onTerminated?: (data: ViolationReportResponse) => void;
}

export function useProctoring({
  sessionId,
  sessionStatus,
  enabled = true,
  isExamReady = true,
  videoRef,
  cameraActive = false,
  onViolationRecorded,
  onTerminated,
}: UseProctoringOptions) {
  const [isFullscreen, setIsFullscreen] = useState<boolean>(
    Boolean(typeof document !== 'undefined' && document.fullscreenElement)
  );
  const [fullscreenPenaltyIssued, setFullscreenPenaltyIssued] = useState<boolean>(false);
  const [activeWarning, setActiveWarning] = useState<ViolationReportResponse | null>(null);
  const [isDetectionPaused, setIsDetectionPaused] = useState<boolean>(false);

  const isTerminatedRef = useRef<boolean>(sessionStatus === 'TERMINATED_CHEATING');
  const activeWarningRef = useRef<ViolationReportResponse | null>(null);
  const isDetectionPausedRef = useRef<boolean>(false);
  const inFlightViolationRef = useRef<boolean>(false);
  const graceTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const isExamReadyRef = useRef<boolean>(isExamReady);
  const isFullscreenConfirmedRef = useRef<boolean>(false);
  const armingWindowUntilRef = useRef<number>(0);
  const suppressBlurUntilRef = useRef<number>(0);
  const isUnloadingRef = useRef<boolean>(false);
  const cameraActiveRef = useRef<boolean>(cameraActive);
  cameraActiveRef.current = cameraActive;

  const captureImmediateSnapshot = useCallback(
    (code: ViolationCode): {
      snapshot: Promise<string | null> | null;
      hadCamera: boolean;
      snapshotStatus: SnapshotStatus | null;
    } => {
      const video = videoRef?.current;
      const srcStream = video?.srcObject instanceof MediaStream ? video.srcObject : null;
      const hasLiveTrack = srcStream
        ? srcStream.getVideoTracks().some((t) => t.readyState === 'live')
        : Boolean(cameraActiveRef.current);

      if (!video || !cameraActiveRef.current || !hasLiveTrack) {
        return { snapshot: null, hadCamera: false, snapshotStatus: 'CAMERA_UNAVAILABLE' };
      }

      const promise = captureWebcamSnapshotAsync(video, { violationCode: code });
      return { snapshot: promise, hadCamera: true, snapshotStatus: null };
    },
    [videoRef]
  );

  useEffect(() => {
    isExamReadyRef.current = isExamReady;
    if (!isExamReady) {
      isFullscreenConfirmedRef.current = false;
      armingWindowUntilRef.current = 0;
      return;
    }
    const active = Boolean(typeof document !== 'undefined' && document.fullscreenElement);
    setIsFullscreen(active);
    if (active) {
      isFullscreenConfirmedRef.current = true;
      armingWindowUntilRef.current = Date.now() + 2000;
      setFullscreenPenaltyIssued(false);
    } else {
      isFullscreenConfirmedRef.current = false;
      armingWindowUntilRef.current = 0;
      setFullscreenPenaltyIssued(false);
    }
  }, [isExamReady]);

  useEffect(() => {
    activeWarningRef.current = activeWarning;
    if (activeWarning && !activeWarning.isTerminated) {
      setIsDetectionPaused(true);
      isDetectionPausedRef.current = true;
      if (graceTimerRef.current) {
        clearTimeout(graceTimerRef.current);
        graceTimerRef.current = null;
      }
    }
  }, [activeWarning]);

  useEffect(() => {
    isDetectionPausedRef.current = isDetectionPaused;
  }, [isDetectionPaused]);

  useEffect(() => {
    return () => {
      if (graceTimerRef.current) clearTimeout(graceTimerRef.current);
    };
  }, []);

  useEffect(() => {
    isTerminatedRef.current = sessionStatus === 'TERMINATED_CHEATING';
    if (sessionStatus === 'TERMINATED_CHEATING') {
      setActiveWarning((prev) => {
        if (prev?.isTerminated) return prev;
        return {
          sessionId,
          trustScore: 0,
          minTrustScore: 50,
          status: 'TERMINATED_CHEATING',
          isTerminated: true,
          violationCode: 'CHEATING_LIMIT_BREACHED' as ViolationCode,
        };
      });
    }
  }, [sessionStatus, sessionId]);

  const reportViolation = useCallback(
    async (
      code: ViolationCode,
      evidenceMeta?: Record<string, unknown>,
      snapshot?: Promise<string | null> | string | null,
      options: {
        beaconOnUnload?: boolean;
        snapshotStatus?: SnapshotStatus | null;
        hadCamera?: boolean;
      } = {}
    ) => {
      if (
        !enabled ||
        !sessionId ||
        isTerminatedRef.current ||
        activeWarningRef.current !== null ||
        isDetectionPausedRef.current ||
        inFlightViolationRef.current
      ) {
        return;
      }

      // First event of a code is never debounced; only suppress repeats within 3s after a send
      if (violationReporter.shouldSuppressRepeat(code)) {
        return;
      }
      violationReporter.markSent(code);
      inFlightViolationRef.current = true;

      // If caller didn't pre-capture or specify snapshotStatus, capture immediately now
      let resolvedSnapshot = snapshot;
      let resolvedStatus = options.snapshotStatus ?? null;
      let hadCamera = options.hadCamera ?? Boolean(snapshot);
      if ((snapshot === undefined || snapshot === null) && !resolvedStatus) {
        const cap = captureImmediateSnapshot(code);
        resolvedSnapshot = cap.snapshot;
        resolvedStatus = cap.snapshotStatus;
        hadCamera = cap.hadCamera;
      }

      // Instant feedback: show pending warning immediately while server confirms
      if (!options.beaconOnUnload) {
        const pendingState: ViolationReportResponse = {
          sessionId,
          violationCode: code,
          trustScore: 100,
          minTrustScore: 50,
          status: 'IN_PROGRESS',
          isPending: true,
        };
        activeWarningRef.current = pendingState;
        setActiveWarning(pendingState);
      }

      try {
        const sendResult = await violationReporter.send(
          sessionId,
          code,
          {
            ...evidenceMeta,
            userAgent: navigator.userAgent,
            timestamp: new Date().toISOString(),
          },
          { ...options, snapshotStatus: resolvedStatus }
        );

        if (!sendResult.ok || !sendResult.data) {
          // Offline/queued or failed: close pending screen quietly (never show unconfirmed final penalty)
          activeWarningRef.current = null;
          setActiveWarning(null);
          setIsDetectionPaused(false);
          isDetectionPausedRef.current = false;
          return;
        }

        const res = sendResult.data;
        if (res.debounced || res.ignored) {
          // Server ignored (warning pending / grace window / debounced): close pending screen quietly
          activeWarningRef.current = null;
          setActiveWarning(null);
          setIsDetectionPaused(false);
          isDetectionPausedRef.current = false;
          return;
        }

        const normalizedScore = res.trustScore ?? res.currentTrustScore ?? res.trust_score ?? 100;
        const normalizedStatus = res.status ?? res.sessionStatus ?? 'IN_PROGRESS';
        const normalizedRes: ViolationReportResponse = {
          ...res,
          violationCode: (res.violationCode ?? res.code ?? code) as ViolationCode,
          trustScore: normalizedScore,
          status: normalizedStatus,
          isPending: false,
          isTerminated: normalizedStatus === 'TERMINATED_CHEATING' || res.isTerminated,
          maxBehaviorWarnings: res.maxBehaviorWarnings ?? res.max_behavior_warnings ?? null,
          behaviorWarningCount: res.behaviorWarningCount ?? res.behavior_warning_count,
          terminationReason: res.terminationReason ?? res.termination_reason ?? null,
          warningText: res.warningText ?? null,
          snapshotUrl: res.snapshotUrl ?? null,
          snapshot_url: res.snapshot_url ?? null,
        };

        // Render confirmed penalty and warning screen from authoritative server response
        activeWarningRef.current = normalizedRes;
        setActiveWarning(normalizedRes);
        onViolationRecorded?.(normalizedRes);

        if (normalizedRes.isTerminated) {
          isTerminatedRef.current = true;
          mediaSession.stopAll();
          onTerminated?.(normalizedRes);
        }

        // Background snapshot upload (never blocks violation POST or warning UI)
        if (res.logId && (resolvedSnapshot || hadCamera)) {
          violationReporter.uploadSnapshotInBackground(
            res.logId,
            resolvedSnapshot ?? null,
            (snapshotUrl, snapshotStatus) => {
              setActiveWarning((prev) => {
                if (prev && (prev.logId === res.logId || prev.warning?.logId === res.logId)) {
                  return {
                    ...prev,
                    snapshotUrl: snapshotUrl ?? prev.snapshotUrl,
                    snapshot_url: snapshotUrl ?? prev.snapshot_url,
                    snapshotStatus: snapshotStatus ?? prev.snapshotStatus,
                  };
                }
                return prev;
              });
            },
            hadCamera
          );
        }
      } catch (err) {
        console.warn('[Proctoring] Failed to transmit violation:', err);
        activeWarningRef.current = null;
        setActiveWarning(null);
        setIsDetectionPaused(false);
        isDetectionPausedRef.current = false;
      } finally {
        inFlightViolationRef.current = false;
      }
    },
    [enabled, sessionId, onViolationRecorded, onTerminated, captureImmediateSnapshot]
  );

  // Flush any offline-queued violations & snapshots immediately on reconnect or mount
  useEffect(() => {
    if (!enabled || !sessionId || sessionStatus !== 'IN_PROGRESS') return;
    const handleOnline = () => {
      void violationReporter.flushOfflineSnapshotQueue((logId, snapshotUrl, snapshotStatus) => {
        setActiveWarning((prev) => {
          if (prev && (prev.logId === logId || prev.warning?.logId === logId)) {
            return {
              ...prev,
              snapshotUrl: snapshotUrl ?? prev.snapshotUrl,
              snapshot_url: snapshotUrl ?? prev.snapshot_url,
              snapshotStatus: snapshotStatus ?? prev.snapshotStatus,
            };
          }
          return prev;
        });
      });
      void violationReporter.flushOfflineQueue(sessionId, (res) => {
        const normalizedScore = res.trustScore ?? res.currentTrustScore ?? res.trust_score ?? 100;
        const normalizedStatus = res.status ?? res.sessionStatus ?? 'IN_PROGRESS';
        const normalizedRes: ViolationReportResponse = {
          ...res,
          violationCode: (res.violationCode ?? res.code ?? 'UNAUTHORIZED_ACTION') as ViolationCode,
          trustScore: normalizedScore,
          status: normalizedStatus,
          isPending: false,
          isTerminated: normalizedStatus === 'TERMINATED_CHEATING' || res.isTerminated,
        };
        activeWarningRef.current = normalizedRes;
        setActiveWarning(normalizedRes);
        onViolationRecorded?.(normalizedRes);
        if (normalizedRes.isTerminated) {
          isTerminatedRef.current = true;
          onTerminated?.(normalizedRes);
        }
      });
    };
    void handleOnline();
    window.addEventListener('online', handleOnline);
    return () => window.removeEventListener('online', handleOnline);
  }, [enabled, sessionId, sessionStatus, onViolationRecorded, onTerminated]);

  const clearWarning = useCallback(async () => {
    const warningId = activeWarning?.warning?.warningId;
    activeWarningRef.current = null;
    setActiveWarning(null);
    let graceSeconds = 5;
    if (sessionId && warningId) {
      try {
        const res = await api.post<{ graceSeconds?: number }>(
          `/sessions/${sessionId}/warnings/${warningId}/ack`
        );
        if (typeof res?.graceSeconds === 'number') {
          graceSeconds = res.graceSeconds;
        }
      } catch (err) {
        console.warn('[Proctoring] Failed to acknowledge warning:', err);
      }
    }

    // Keep detectors paused during grace window
    setIsDetectionPaused(true);
    isDetectionPausedRef.current = true;
    if (graceTimerRef.current) clearTimeout(graceTimerRef.current);
    graceTimerRef.current = setTimeout(() => {
      setIsDetectionPaused(false);
      isDetectionPausedRef.current = false;
      graceTimerRef.current = null;
    }, graceSeconds * 1000);
  }, [sessionId, activeWarning]);

  const requestFullscreen = useCallback(async () => {
    // Ignore transient blur caused by the browser's fullscreen prompt
    suppressBlurUntilRef.current = Date.now() + 1500;
    try {
      if (!document.fullscreenElement) {
        await document.documentElement.requestFullscreen();
      }
      const active = Boolean(document.fullscreenElement);
      setIsFullscreen(active);
      if (active) {
        setFullscreenPenaltyIssued(false);
        if (isExamReadyRef.current) {
          isFullscreenConfirmedRef.current = true;
          armingWindowUntilRef.current = Date.now() + 2000;
        }
      }
    } catch (err) {
      console.warn('[Proctoring] Fullscreen request rejected:', err);
      setIsFullscreen(Boolean(document.fullscreenElement));
    }
  }, []);

  useEffect(() => {
    if (!enabled || !sessionId || sessionStatus !== 'IN_PROGRESS') {
      return;
    }

    // 1. Visibility Change & Window Blur -> TAB_SWITCH (deduped within 1s; ignore unload/reload transitions)
    const handleBeforeUnload = () => {
      isUnloadingRef.current = true;
      setTimeout(() => {
        isUnloadingRef.current = false;
      }, 1500);
    };

    const handleVisibilityChange = () => {
      if (isUnloadingRef.current || activeWarningRef.current !== null || isDetectionPausedRef.current) return;
      if (document.hidden) {
        if (violationReporter.isDuplicateIncident('TAB_SWITCH', 1000)) return;
        const cap = captureImmediateSnapshot('TAB_SWITCH');
        reportViolation('TAB_SWITCH', { trigger: 'visibilitychange_hidden' }, cap.snapshot, {
          hadCamera: cap.hadCamera,
          snapshotStatus: cap.snapshotStatus,
        });
      }
    };

    const handleWindowBlur = () => {
      if (isUnloadingRef.current || activeWarningRef.current !== null || isDetectionPausedRef.current) return;
      if (Date.now() < suppressBlurUntilRef.current) return;
      if (violationReporter.isDuplicateIncident('TAB_SWITCH', 1000)) return;
      const cap = captureImmediateSnapshot('TAB_SWITCH');
      reportViolation('TAB_SWITCH', { trigger: 'window_blur' }, cap.snapshot, {
        hadCamera: cap.hadCamera,
        snapshotStatus: cap.snapshotStatus,
      });
    };

    // 2. Fullscreen Change -> FULLSCREEN_EXIT (armed only after exam is ready + fullscreen confirmed + 2s window)
    const handleFullscreenChange = () => {
      const active = Boolean(document.fullscreenElement);
      setIsFullscreen(active);
      if (active) {
        setFullscreenPenaltyIssued(false);
        if (isExamReadyRef.current) {
          isFullscreenConfirmedRef.current = true;
          armingWindowUntilRef.current = Date.now() + 2000;
        }
        return;
      }

      if (!isExamReadyRef.current || !isFullscreenConfirmedRef.current) return;
      if (Date.now() < armingWindowUntilRef.current) return;
      if (activeWarningRef.current !== null || isDetectionPausedRef.current) return;

      setFullscreenPenaltyIssued(true);
      const cap = captureImmediateSnapshot('FULLSCREEN_EXIT');
      reportViolation('FULLSCREEN_EXIT', { trigger: 'fullscreen_exit' }, cap.snapshot, {
        hadCamera: cap.hadCamera,
        snapshotStatus: cap.snapshotStatus,
      });
    };

    // 3. Clipboard, Context Menu, Selection & Drag -> COPY_PASTE (deduped within 350ms)
    const reportCopyPaste = (action: string, e?: Event) => {
      if (activeWarningRef.current !== null || isDetectionPausedRef.current) return;
      if (e) e.preventDefault();
      if (violationReporter.isDuplicateIncident('COPY_PASTE', 350)) return;
      const cap = captureImmediateSnapshot('COPY_PASTE');
      reportViolation('COPY_PASTE', { action }, cap.snapshot, {
        hadCamera: cap.hadCamera,
        snapshotStatus: cap.snapshotStatus,
      });
    };

    const handleCopy = (e: ClipboardEvent) => reportCopyPaste('copy', e);
    const handleCut = (e: ClipboardEvent) => reportCopyPaste('cut', e);
    const handlePaste = (e: ClipboardEvent) => reportCopyPaste('paste', e);
    const handleContextMenu = (e: MouseEvent) => reportCopyPaste('contextmenu', e);
    const handleSelectStart = (e: Event) => {
      const target = e.target as HTMLElement | null;
      if (target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.isContentEditable)) {
        return;
      }
      if (target?.closest('[data-question-text="true"], .select-none')) {
        reportCopyPaste('selectstart', e);
      }
    };
    const handleDragStart = (e: DragEvent) => {
      reportCopyPaste('dragstart', e);
    };

    // 4. Keyboard Shortcuts (DevTools + Clipboard/PrintScreen)
    const handleKeyDown = (e: KeyboardEvent) => {
      if (activeWarningRef.current !== null || isDetectionPausedRef.current) return;
      const keyLower = e.key.toLowerCase();
      const mod = e.ctrlKey || e.metaKey;

      const isDevToolsKey =
        e.key === 'F12' ||
        (e.ctrlKey && e.shiftKey && (keyLower === 'i' || keyLower === 'j' || keyLower === 'c')) ||
        (e.metaKey && e.altKey && (keyLower === 'i' || keyLower === 'j' || keyLower === 'c')) ||
        (mod && keyLower === 'u');

      if (isDevToolsKey) {
        e.preventDefault();
        e.stopPropagation();
        const cap = captureImmediateSnapshot('DEVTOOLS_OPEN');
        reportViolation('DEVTOOLS_OPEN', { trigger: 'keyboard_shortcut', key: e.key }, cap.snapshot, {
          hadCamera: cap.hadCamera,
          snapshotStatus: cap.snapshotStatus,
        });
        return;
      }

      if (e.altKey && e.key === 'Tab') {
        if (!violationReporter.isDuplicateIncident('TAB_SWITCH', 1000)) {
          const cap = captureImmediateSnapshot('TAB_SWITCH');
          reportViolation('TAB_SWITCH', { trigger: 'alt_tab_keydown' }, cap.snapshot, {
            hadCamera: cap.hadCamera,
            snapshotStatus: cap.snapshotStatus,
          });
        }
        return;
      }

      const isClipboardShortcut =
        (mod && (keyLower === 'c' || keyLower === 'x' || keyLower === 'v' || keyLower === 'a')) ||
        (e.ctrlKey && e.key === 'Insert') ||
        (e.shiftKey && e.key === 'Insert');

      if (isClipboardShortcut) {
        reportCopyPaste(`keydown_${keyLower}`, e);
      }
    };

    const handleKeyUp = (e: KeyboardEvent) => {
      if (activeWarningRef.current !== null || isDetectionPausedRef.current) return;
      if (e.key === 'PrintScreen') {
        reportCopyPaste('printscreen', e);
      }
    };

    // 5. DevTools Dimension Delta Heuristic & Timing
    const devToolsInterval = setInterval(() => {
      if (activeWarningRef.current !== null || isDetectionPausedRef.current) return;
      const threshold = 160;
      const widthDelta = window.outerWidth - window.innerWidth;
      const heightDelta = window.outerHeight - window.innerHeight;

      if (widthDelta > threshold || heightDelta > threshold) {
        const cap = captureImmediateSnapshot('DEVTOOLS_OPEN');
        reportViolation('DEVTOOLS_OPEN', {
          trigger: 'window_dimension_delta',
          widthDelta,
          heightDelta,
        }, cap.snapshot, {
          hadCamera: cap.hadCamera,
          snapshotStatus: cap.snapshotStatus,
        });
      }
    }, 500);

    window.addEventListener('beforeunload', handleBeforeUnload);
    document.addEventListener('visibilitychange', handleVisibilityChange);
    window.addEventListener('blur', handleWindowBlur);
    document.addEventListener('fullscreenchange', handleFullscreenChange);
    document.addEventListener('copy', handleCopy);
    document.addEventListener('cut', handleCut);
    document.addEventListener('paste', handlePaste);
    document.addEventListener('contextmenu', handleContextMenu);
    document.addEventListener('selectstart', handleSelectStart);
    document.addEventListener('dragstart', handleDragStart);
    window.addEventListener('keydown', handleKeyDown, true);
    window.addEventListener('keyup', handleKeyUp, true);

    return () => {
      window.removeEventListener('beforeunload', handleBeforeUnload);
      document.removeEventListener('visibilitychange', handleVisibilityChange);
      window.removeEventListener('blur', handleWindowBlur);
      document.removeEventListener('fullscreenchange', handleFullscreenChange);
      document.removeEventListener('copy', handleCopy);
      document.removeEventListener('cut', handleCut);
      document.removeEventListener('paste', handlePaste);
      document.removeEventListener('contextmenu', handleContextMenu);
      document.removeEventListener('selectstart', handleSelectStart);
      document.removeEventListener('dragstart', handleDragStart);
      window.removeEventListener('keydown', handleKeyDown, true);
      window.removeEventListener('keyup', handleKeyUp, true);
      clearInterval(devToolsInterval);
    };
  }, [enabled, sessionId, sessionStatus, reportViolation, captureImmediateSnapshot]);

  return {
    isFullscreen,
    fullscreenPenaltyIssued,
    activeWarning,
    setActiveWarning,
    clearWarning,
    isDetectionPaused,
    reportViolation,
    requestFullscreen,
  };
}
