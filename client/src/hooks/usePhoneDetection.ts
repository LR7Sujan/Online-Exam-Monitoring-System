import { useEffect, useRef, useState } from 'react';
import {
  InstantPhoneTracker,
  PhoneDetectionWindow,
} from '../utils/phoneDetector';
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
  confidenceThreshold = 0.6,
  onViolation,
}: UsePhoneDetectionOptions) {
  const [phoneOk, setPhoneOk] = useState<boolean>(false);
  const [phoneStatusText, setPhoneStatusText] = useState<string>('Phone check: Starting');
  const [modelError, setModelError] = useState<string | null>(null);
  const [modelLoaded] = useState<boolean>(true);
  const [lastPhoneSampleAt, setLastPhoneSampleAt] = useState<number | null>(null);
  const [nowTick, setNowTick] = useState<number>(() => Date.now());
  const startedAtRef = useRef<number>(Date.now());

  const trackerRef = useRef<InstantPhoneTracker>(new InstantPhoneTracker());
  // Legacy compatibility window for any external references
  const legacyWindowRef = useRef<PhoneDetectionWindow>(new PhoneDetectionWindow(5, 3));
  const onViolationRef = useRef(onViolation);
  onViolationRef.current = onViolation;

  const thresholdRef = useRef(confidenceThreshold);
  thresholdRef.current = confidenceThreshold;

  // 1s staleness ticker
  useEffect(() => {
    if (!enabled) return;
    const id = setInterval(() => setNowTick(Date.now()), 1000);
    return () => clearInterval(id);
  }, [enabled]);

  // Reset / cooldown tracker if detection is paused by warning gate
  useEffect(() => {
    if (isPaused) {
      trackerRef.current.setCooldown(3);
      legacyWindowRef.current.reset();
      if (!cameraActive) {
        setPhoneStatusText('Phone check: Unavailable');
      } else if (!modelError) {
        setPhoneStatusText('Phone check: Paused');
      }
    }
  }, [isPaused, modelError, cameraActive]);

  // Immediately clear to Unavailable when camera goes offline
  useEffect(() => {
    if (!cameraActive) {
      setPhoneOk(false);
      setLastPhoneSampleAt(null);
      setPhoneStatusText('Phone check: Unavailable');
    } else {
      startedAtRef.current = Date.now();
    }
  }, [cameraActive]);

  // Main Detection Loop (~250ms interval, off-thread worker processing)
  useEffect(() => {
    if (!enabled || isPaused || !cameraActive) {
      return;
    }

    let isRunning = false;

    const intervalId = setInterval(async () => {
      // Pause detection when the browser tab is hidden or previous check is in-flight
      if (typeof document !== 'undefined' && document.hidden) {
        return;
      }
      if (isRunning) return;

      const video = videoRef.current;
      if (!video || video.readyState < 2) return;

      isRunning = true;
      try {
        const threshold = thresholdRef.current ?? 0.6;
        // Offload detection to Web Worker with 320x240 ImageBitmap (<0.5ms main thread time)
        const result = await detectorWorkerClient.detectPhone(video, threshold);
        setLastPhoneSampleAt(Date.now());
        setModelError(null);
        const check = trackerRef.current.recordCheck(result.detected);

        if (result.detected) {
          setPhoneOk(false);
          const scorePercent = Math.round((result.score ?? threshold) * 100);
          setPhoneStatusText(`Phone Detected (${scorePercent}%)`);
        } else {
          setPhoneOk(true);
          setPhoneStatusText('Phone check: Active');
        }

        // INSTANT PHONE PENALTY: single frame trigger
        if (check.shouldReport) {
          // Asynchronous snapshot capture on full resolution with bounding box
          const snapshotPromise = captureWebcamSnapshotAsync(video, {
            violationCode: 'PHONE_DETECTED',
            box: result.box,
          }).then((s) => s || captureWebcamSnapshotWithBox(video, result.box));

          if (onViolationRef.current) {
            onViolationRef.current(
              'PHONE_DETECTED',
              {
                reason: `Mobile phone visible in camera view (confidence: ${Math.round((result.score ?? threshold) * 100)}%)`,
                confidence: result.score ?? threshold,
                box: result.box,
                threshold,
                instant: true,
              },
              snapshotPromise
            );
          }
        }
      } catch (err: unknown) {
        const msg =
          err instanceof Error ? err.message : 'Phone detection model unavailable';
        setModelError(msg);
        setPhoneOk(false);
        setPhoneStatusText('Phone check: Unavailable');
      } finally {
        isRunning = false;
      }
    }, 250);

    mediaSession.registerInterval(intervalId);

    return () => {
      clearInterval(intervalId);
    };
  }, [enabled, isPaused, cameraActive, videoRef, modelLoaded]);

  const phoneFresh =
    lastPhoneSampleAt !== null && nowTick - lastPhoneSampleAt <= DETECTOR_HEARTBEAT_STALE_MS;

  const phoneHealth: SensorHealth = !enabled
    ? { state: 'unavailable', reason: 'Session inactive' }
    : !cameraActive
    ? { state: 'unavailable', reason: 'Camera offline' }
    : modelError
    ? { state: 'unavailable', reason: modelError }
    : isPaused
    ? { state: 'paused', reason: 'Paused during active warning' }
    : phoneFresh
    ? { state: 'active', reason: phoneOk ? 'No phone detected' : phoneStatusText }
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
    modelError,
    modelLoaded,
    tracker: legacyWindowRef.current,
    instantTracker: trackerRef.current,
  };
}
