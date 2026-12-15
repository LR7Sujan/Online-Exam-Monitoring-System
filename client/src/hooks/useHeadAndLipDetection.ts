import { useEffect, useRef, useState } from 'react';
import {
  CalibrationAccumulator,
  HeadAndLipEvaluator,
  type HeadOrLipViolationCode,
  type StrictDetectorThresholds,
} from '../proctoring/headAndLipMath';
import { loadCalibrationBaseline, saveCalibrationBaseline } from '../proctoring/calibrationStore';
import { detectorWorkerClient, type FaceTrackerStatus } from '../utils/detectorWorkerClient';
import { captureWebcamSnapshot, captureWebcamSnapshotAsync } from '../utils/faceDetector';

export interface HeadLipLiveTelemetry {
  status: FaceTrackerStatus;
  calibrated: boolean;
  yaw: number;
  pitch: number;
  roll: number;
  deltaYaw: number;
  deltaPitch: number;
  mouthOpenness: number;
  oscillationCount: number;
  faceCount: number;
  fps: number;
  inferenceMs: number;
  approachingLimit?: boolean;
  state: 'starting' | 'calibrating' | 'neutral' | 'paused' | 'unavailable' | HeadOrLipViolationCode;
}

interface UseHeadAndLipDetectionOptions {
  videoRef: React.RefObject<HTMLVideoElement | null>;
  enabled?: boolean;
  isPaused?: boolean;
  isSpeaking?: boolean;
  requireAudioForLip?: boolean;
  thresholds?: Partial<StrictDetectorThresholds>;
  onUnavailable?: (reason: string) => void;
  onViolation?: (
    code: HeadOrLipViolationCode,
    evidenceMeta: Record<string, unknown>,
    snapshot?: Promise<string | null> | string | null
  ) => void;
}

export function useHeadAndLipDetection({
  videoRef,
  enabled = true,
  isPaused = false,
  isSpeaking = false,
  requireAudioForLip = false,
  thresholds,
  onUnavailable,
  onViolation,
}: UseHeadAndLipDetectionOptions) {
  const [telemetry, setTelemetry] = useState<HeadLipLiveTelemetry>({
    status: 'starting',
    calibrated: false,
    yaw: 0,
    pitch: 0,
    roll: 0,
    deltaYaw: 0,
    deltaPitch: 0,
    mouthOpenness: 0,
    oscillationCount: 0,
    faceCount: 0,
    fps: 0,
    inferenceMs: 0,
    state: 'starting',
  });

  const evaluatorRef = useRef<HeadAndLipEvaluator | null>(null);
  const calibAccRef = useRef<CalibrationAccumulator>(new CalibrationAccumulator(25));
  const onViolationRef = useRef(onViolation);
  onViolationRef.current = onViolation;
  const onUnavailableRef = useRef(onUnavailable);
  onUnavailableRef.current = onUnavailable;
  const isSpeakingRef = useRef(isSpeaking);
  isSpeakingRef.current = isSpeaking;
  const requireAudioRef = useRef(requireAudioForLip);
  requireAudioRef.current = requireAudioForLip;
  const unavailableNotifiedRef = useRef(false);

  // Initialize FaceLandmarker lazily in Web Worker when enabled
  useEffect(() => {
    if (!enabled) return;
    let cancelled = false;
    detectorWorkerClient.initFaceLandmarker().then((status) => {
      if (cancelled) return;
      if (status === 'unavailable') {
        setTelemetry((prev) => ({ ...prev, status: 'unavailable', state: 'unavailable' }));
        if (!unavailableNotifiedRef.current) {
          unavailableNotifiedRef.current = true;
          onUnavailableRef.current?.('FaceLandmarker worker unavailable');
        }
      } else {
        const existingBaseline = loadCalibrationBaseline();
        if (existingBaseline && !evaluatorRef.current) {
          evaluatorRef.current = new HeadAndLipEvaluator(existingBaseline, thresholds);
        }
        setTelemetry((prev) => ({
          ...prev,
          status: 'active',
          calibrated: Boolean(existingBaseline),
          state: existingBaseline ? 'neutral' : 'calibrating',
        }));
      }
    });
    return () => {
      cancelled = true;
    };
  }, [enabled]);

  // Reset trackers when paused (warning open or tab hidden)
  useEffect(() => {
    if (isPaused) {
      evaluatorRef.current?.resetTrackers();
      setTelemetry((prev) => ({
        ...prev,
        state: prev.status === 'unavailable' ? 'unavailable' : 'paused',
      }));
    }
  }, [isPaused]);

  // 25-30 fps worker loop (36ms interval, old frames dropped automatically if worker busy)
  useEffect(() => {
    if (!enabled || isPaused) return;

    let stopped = false;
    let frameTimes: number[] = [];
    let lastUiUpdate = 0;

    const timer = setInterval(async () => {
      if (stopped) return;
      if (typeof document !== 'undefined' && document.hidden) return;
      const video = videoRef.current;
      if (!video || video.readyState < 2 || video.videoWidth <= 0) return;

      const res = await detectorWorkerClient.analyzeFace(video);
      if (stopped || !res) return;

      const now = performance.now();
      frameTimes.push(now);
      frameTimes = frameTimes.filter((t) => now - t <= 1000);
      const fps = frameTimes.length;

      // Auto-calibrate if no baseline exists yet (e.g., direct exam resume)
      if (!evaluatorRef.current) {
        const saved = loadCalibrationBaseline();
        if (saved) {
          evaluatorRef.current = new HeadAndLipEvaluator(saved, thresholds);
        } else if (res.faceCount > 0 && res.pose && res.lip && !res.isBlurryOrDark) {
          calibAccRef.current.addSample(res.pose, res.lip, res.faceSize);
          if (calibAccRef.current.isReady()) {
            const baseline = calibAccRef.current.finalize(Date.now());
            if (baseline) {
              saveCalibrationBaseline(baseline);
              evaluatorRef.current = new HeadAndLipEvaluator(baseline, thresholds);
            }
          }
        }
        if (!evaluatorRef.current) {
          if (now - lastUiUpdate > 150) {
            lastUiUpdate = now;
            setTelemetry((prev) => ({
              ...prev,
              status: 'active',
              calibrated: false,
              faceCount: res.faceCount,
              fps,
              inferenceMs: Number(res.inferenceMs.toFixed(1)),
              state: 'calibrating',
            }));
          }
          return;
        }
      }

      const evalRes = evaluatorRef.current.evaluate({
        timestampMs: now,
        faceCount: res.faceCount,
        pose: res.pose,
        lip: res.lip,
        faceSize: res.faceSize,
        confidence: res.confidence,
        isBlurryOrDark: res.isBlurryOrDark,
      });

      if (evalRes.violation) {
        const v = evalRes.violation;
        // Optional admin mode: require audio speech to corroborate LIP_MOVEMENT
        if (v.code === 'LIP_MOVEMENT' && requireAudioRef.current && !isSpeakingRef.current) {
          // Wait for audio corroboration
        } else {
          const snapshotPromise = captureWebcamSnapshotAsync(video, { violationCode: v.code }).then(
            (s) => s || captureWebcamSnapshot(video)
          );
          onViolationRef.current?.(
            v.code,
            {
              direction: v.direction,
              angleDeg: v.angleDeg,
              faceLossFallback: Boolean(v.faceLossFallback),
              oscillationTriggered: Boolean(v.oscillationTriggered),
              audioCorroborated: isSpeakingRef.current,
              deltaYaw: Number(evalRes.deltaYaw.toFixed(1)),
              deltaPitch: Number(evalRes.deltaPitch.toFixed(1)),
              deltaLipAperture: Number(evalRes.deltaLipAperture.toFixed(4)),
            },
            snapshotPromise
          );
        }
      }

      if (now - lastUiUpdate > 150 || evalRes.violation) {
        lastUiUpdate = now;
        const approachingLimit =
          !evalRes.violation &&
          (Math.abs(evalRes.deltaYaw) >= 13 || evalRes.deltaPitch <= -11 || evalRes.deltaPitch >= 13);
        setTelemetry({
          status: 'active',
          calibrated: true,
          yaw: Number((evalRes.smoothedPose?.yaw ?? res.pose?.yaw ?? 0).toFixed(1)),
          pitch: Number((evalRes.smoothedPose?.pitch ?? res.pose?.pitch ?? 0).toFixed(1)),
          roll: Number((evalRes.smoothedPose?.roll ?? res.pose?.roll ?? 0).toFixed(1)),
          deltaYaw: Number(evalRes.deltaYaw.toFixed(1)),
          deltaPitch: Number(evalRes.deltaPitch.toFixed(1)),
          mouthOpenness: Number((evalRes.deltaLipAperture || 0).toFixed(3)),
          oscillationCount: evalRes.oscillationCount,
          faceCount: res.faceCount,
          fps,
          inferenceMs: Number(res.inferenceMs.toFixed(1)),
          approachingLimit,
          state: evalRes.violation ? evalRes.violation.code : 'neutral',
        });
      }
    }, 36);

    return () => {
      stopped = true;
      clearInterval(timer);
    };
  }, [enabled, isPaused, videoRef]);

  return {
    telemetry,
  };
}
