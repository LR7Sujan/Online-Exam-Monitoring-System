import { useEffect, useRef, useState } from 'react';
import {
  applyPhoneFalsePositiveGuards,
  computeAdaptiveIntervalMs,
  DEFAULT_PHONE_DETECTOR_CONFIG,
  PhoneCandidateTracker,
  type PhoneDetectorConfig,
  type RectBox,
} from '../proctoring/phoneDetectorV2';
import { detectorWorkerClient } from '../utils/detectorWorkerClient';
import {
  captureWebcamSnapshotWithBox,
  captureWebcamSnapshotAsync,
} from '../utils/faceDetector';
import { mediaSession } from '../proctoring/mediaSession';
import { DETECTOR_HEARTBEAT_STALE_MS, type SensorHealth } from '../proctoring/sensorHealth';

interface UsePhoneDetectionOptions {
  videoRef: React.RefObject<HTMLVideoElement | null>;
  cameraActive?: boolean;
  enabled?: boolean;
  isPaused?: boolean;
  confidenceThreshold?: number;
  highThreshold?: number;
  moderateThreshold?: number;
  confirmationFrames?: number;
  ignoreStaticObjects?: boolean;
  advancedSignals?: boolean;
  faceBox?: RectBox | null;
  onUnavailable?: (reason: string) => void;
  onStaticObjectNote?: (meta: Record<string, unknown>) => void;
  onPossiblePhoneNote?: (note: string | null) => void;
  onViolation?: (
    code: 'PHONE_DETECTED',
    evidenceMeta: Record<string, unknown>,
    snapshot?: Promise<string | null> | string | null
  ) => void;
}

export function usePhoneDetection({
  videoRef,
  cameraActive = true,
  enabled = true,
  isPaused = false,
  confidenceThreshold,
  highThreshold = DEFAULT_PHONE_DETECTOR_CONFIG.highThreshold,
  moderateThreshold = DEFAULT_PHONE_DETECTOR_CONFIG.moderateThreshold,
  confirmationFrames = DEFAULT_PHONE_DETECTOR_CONFIG.confirmationFrames,
  ignoreStaticObjects = DEFAULT_PHONE_DETECTOR_CONFIG.ignoreStaticObjects,
  advancedSignals = false,
  faceBox = null,
  onUnavailable,
  onStaticObjectNote,
  onPossiblePhoneNote,
  onViolation,
}: UsePhoneDetectionOptions) {
  const [phoneOk, setPhoneOk] = useState<boolean>(false);
  const [phoneStatusText, setPhoneStatusText] = useState<string>('Phone check: Starting');
  const [modelError, setModelError] = useState<string | null>(null);
  const [modelLoaded, setModelLoaded] = useState<boolean>(false);
  const [lastPhoneSampleAt, setLastPhoneSampleAt] = useState<number | null>(null);
  const [lastInferenceMs, setLastInferenceMs] = useState<number | null>(null);
  const [fps, setFps] = useState<number>(0);
  const [nowTick, setNowTick] = useState<number>(() => Date.now());
  const startedAtRef = useRef<number>(Date.now());
  const unavailableNotifiedRef = useRef<boolean>(false);
  const sampleTimestampsRef = useRef<number[]>([]);

  const trackerRef = useRef<PhoneCandidateTracker>(new PhoneCandidateTracker());
  const onViolationRef = useRef(onViolation);
  onViolationRef.current = onViolation;
  const onUnavailableRef = useRef(onUnavailable);
  onUnavailableRef.current = onUnavailable;
  const onStaticObjectNoteRef = useRef(onStaticObjectNote);
  onStaticObjectNoteRef.current = onStaticObjectNote;
  const onPossiblePhoneNoteRef = useRef(onPossiblePhoneNote);
  onPossiblePhoneNoteRef.current = onPossiblePhoneNote;
  const advancedSignalsRef = useRef(advancedSignals);
  advancedSignalsRef.current = advancedSignals;
  const lastAdvisoryAtRef = useRef(0);

  const resolvedHigh = confidenceThreshold ?? highThreshold;
  const configRef = useRef<PhoneDetectorConfig>({
    highThreshold: resolvedHigh,
    moderateThreshold: Math.min(moderateThreshold, resolvedHigh),
    confirmationFrames,
    ignoreStaticObjects,
  });
  configRef.current = {
    highThreshold: resolvedHigh,
    moderateThreshold: Math.min(moderateThreshold, resolvedHigh),
    confirmationFrames,
    ignoreStaticObjects,
  };

  const faceBoxRef = useRef<RectBox | null>(faceBox);
  faceBoxRef.current = faceBox;

  // 1s staleness ticker
  useEffect(() => {
    if (!enabled) return;
    const id = setInterval(() => setNowTick(Date.now()), 1000);
    return () => clearInterval(id);
  }, [enabled]);

  useEffect(() => {
    if (!enabled || !cameraActive || isPaused) {
      if (!enabled || !cameraActive) {
        setPhoneOk(false);
        setPhoneStatusText('Phone check: Unavailable');
      } else if (isPaused) {
        setPhoneStatusText('Phone check: Paused');
      }
      return;
    }

    let isCancelled = false;
    let timerId: ReturnType<typeof setTimeout> | null = null;
    startedAtRef.current = Date.now();
    unavailableNotifiedRef.current = false;

    const scheduleNext = (delayMs: number) => {
      if (isCancelled || mediaSession.isSessionStopped()) return;
      timerId = setTimeout(() => {
        void runCycle();
      }, delayMs);
    };

    const runCycle = async () => {
      if (isCancelled || mediaSession.isSessionStopped()) return;

      // Pause cleanly when tab is hidden
      if (typeof document !== 'undefined' && document.hidden) {
        scheduleNext(300);
        return;
      }

      const video = videoRef.current;
      if (!video || video.readyState < 2 || video.videoWidth <= 0) {
        scheduleNext(200);
        return;
      }

      try {
        const cfg = configRef.current;
        const workerMinScore = advancedSignalsRef.current ? Math.min(0.25, cfg.moderateThreshold) : cfg.moderateThreshold;
        const result = await detectorWorkerClient.detectPhone(video, workerMinScore, {
          highThreshold: cfg.highThreshold,
          enableRoiPass: true,
        });
        if (isCancelled || mediaSession.isSessionStopped()) return;

        const now = Date.now();
        setModelLoaded(true);
        setModelError(null);
        setLastPhoneSampleAt(now);
        if (typeof result.inferenceMs === 'number') {
          setLastInferenceMs(result.inferenceMs);
        }

        // Rolling 1-second FPS calculation
        sampleTimestampsRef.current.push(now);
        sampleTimestampsRef.current = sampleTimestampsRef.current.filter((ts) => now - ts <= 1000);
        setFps(sampleTimestampsRef.current.length);

        const rawCandidates = result.candidates?.length
          ? result.candidates
          : result.box
          ? [result.box]
          : [];

        const guarded = rawCandidates
          .map((cand) =>
            applyPhoneFalsePositiveGuards(cand, {
              frameWidth: video.videoWidth,
              frameHeight: video.videoHeight,
              faceBox: faceBoxRef.current,
              glareScore: result.glareScore,
            })
          )
          .filter((g) => !g.rejectedReason)
          .map((g) => g.box);

        const decision = trackerRef.current.recordFrame(guarded, cfg, now);

        // Advanced signals (off by default): low-confidence hand-zone object raises proctor attention without penalty
        if (advancedSignalsRef.current && !decision.shouldReport) {
          const lowHandZone = guarded.find(
            (c) =>
              (c.score ?? 0) >= 0.25 &&
              (c.score ?? 0) < cfg.moderateThreshold &&
              c.y + c.height * 0.5 >= video.videoHeight * 0.35
          );
          if (lowHandZone && now - lastAdvisoryAtRef.current >= 5000) {
            lastAdvisoryAtRef.current = now;
            onPossiblePhoneNoteRef.current?.(
              `Possible phone (${Math.round((lowHandZone.score ?? 0) * 100)}%)`
            );
          } else if (!lowHandZone && now - lastAdvisoryAtRef.current >= 8000) {
            onPossiblePhoneNoteRef.current?.(null);
          }
        }

        if (decision.isStaticObjectNote && decision.staticBox) {
          onStaticObjectNoteRef.current?.({
            source: 'phone_static_object_guard',
            score: decision.score,
            box: decision.staticBox,
          });
        }

        if (decision.shouldReport && decision.box) {
          const scorePercent = Math.round(decision.score * 100);
          setPhoneOk(false);
          setPhoneStatusText(`Phone Detected (${scorePercent}%)`);

          const snap =
            captureWebcamSnapshotWithBox(video, decision.box) ||
            captureWebcamSnapshotAsync(video, {
              box: decision.box,
              violationCode: 'PHONE_DETECTED',
            });

          trackerRef.current.setCooldown(3, now);
          onViolationRef.current?.(
            'PHONE_DETECTED',
            {
              source: 'yolox_v2_worker',
              runtime: result.runtime ?? 'unknown',
              confidence: Number(decision.score.toFixed(3)),
              box: decision.box,
              consecutiveFrames: decision.consecutiveFrames,
              inferenceMs: result.inferenceMs,
            },
            snap
          );
        } else if (decision.box && decision.score >= cfg.moderateThreshold) {
          setPhoneOk(false);
          setPhoneStatusText(`Phone Check: Confirming (${Math.round(decision.score * 100)}%)`);
        } else {
          setPhoneOk(true);
          setPhoneStatusText('Phone check: Active');
        }

        scheduleNext(computeAdaptiveIntervalMs(result.inferenceMs ?? null));
      } catch (err) {
        if (!isCancelled) {
          const msg = err instanceof Error ? err.message : 'Phone detector failed';
          setModelError(msg);
          setPhoneOk(false);
          setPhoneStatusText('Phone check: Unavailable');
          if (!unavailableNotifiedRef.current) {
            unavailableNotifiedRef.current = true;
            onUnavailableRef.current?.(msg);
          }
          scheduleNext(500);
        }
      }
    };

    // Warm up worker model and start adaptive loop
    void detectorWorkerClient.initPhoneDetector().then((status) => {
      if (isCancelled) return;
      if (status === 'unavailable') {
        setModelError('Phone detector failed to initialize');
        setPhoneStatusText('Phone check: Unavailable');
        if (!unavailableNotifiedRef.current) {
          unavailableNotifiedRef.current = true;
          onUnavailableRef.current?.('Phone detector failed to initialize');
        }
      } else {
        setModelLoaded(true);
        scheduleNext(50);
      }
    });

    return () => {
      isCancelled = true;
      if (timerId !== null) clearTimeout(timerId);
    };
  }, [enabled, cameraActive, isPaused, videoRef]);

  const phoneFresh =
    lastPhoneSampleAt !== null && nowTick - lastPhoneSampleAt <= DETECTOR_HEARTBEAT_STALE_MS;

  const phoneHealth: SensorHealth = !enabled
    ? { state: 'unavailable', reason: 'Phone detector disabled' }
    : !cameraActive
    ? { state: 'unavailable', reason: 'Camera inactive' }
    : modelError
    ? { state: 'unavailable', reason: modelError }
    : isPaused
    ? { state: 'paused', reason: 'Paused during active warning' }
    : phoneFresh
    ? {
        state: 'active',
        reason: phoneOk ? 'No phone detected' : phoneStatusText,
        inferenceMs: lastInferenceMs ?? undefined,
        fps,
      }
    : nowTick - startedAtRef.current < DETECTOR_HEARTBEAT_STALE_MS
    ? { state: 'starting', reason: 'Starting phone detector' }
    : { state: 'unavailable', reason: 'Phone detector heartbeat timed out' };

  const effectiveStatusText =
    phoneHealth.state === 'unavailable'
      ? 'Phone check: Unavailable'
      : phoneHealth.state === 'paused'
      ? 'Phone check: Paused'
      : phoneHealth.state === 'starting'
      ? 'Phone check: Starting'
      : phoneStatusText;

  return {
    phoneOk,
    phoneStatusText: effectiveStatusText,
    phoneHealth,
    lastInferenceMs,
    fps,
    modelError,
    modelLoaded,
    tracker: trackerRef.current,
    instantTracker: trackerRef.current,
  };
}
