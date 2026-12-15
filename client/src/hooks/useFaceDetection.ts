import { useCallback, useEffect, useRef, useState } from 'react';
import {
  captureWebcamSnapshot,
  captureWebcamSnapshotAsync,
  detectFacesInVideo,
  drawBoundingBoxesOnCanvas,
  initMediaPipeDetector,
  MultiFaceTracker,
  type DetectionResult,
} from '../utils/faceDetector';
import { mediaSession } from '../proctoring/mediaSession';
import { DETECTOR_HEARTBEAT_STALE_MS, type SensorHealth } from '../proctoring/sensorHealth';

import type { CameraIssueReason } from '../components/student/CameraDeniedBlocker';

interface UseFaceDetectionOptions {
  enabled?: boolean;
  isPaused?: boolean;
  onSensorDrop?: (device: 'camera' | 'microphone') => void;
  onViolation?: (
    code: 'NO_FACE' | 'MULTIPLE_FACES',
    evidenceMeta: Record<string, unknown>,
    snapshot?: Promise<string | null> | string | null
  ) => void;
}

export function useFaceDetection({
  enabled = true,
  isPaused = false,
  onSensorDrop,
  onViolation,
}: UseFaceDetectionOptions = {}) {
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);

  const [cameraActive, setCameraActive] = useState<boolean>(false);
  const [cameraDenied, setCameraDenied] = useState<boolean>(false);
  const [cameraIssueReason, setCameraIssueReason] = useState<CameraIssueReason>('permission_denied');
  const [deniedDevice, setDeniedDevice] = useState<'camera' | 'microphone' | 'both'>('camera');
  const [faceCount, setFaceCount] = useState<number>(1);
  const [faceOk, setFaceOk] = useState<boolean>(true);
  const [statusText, setStatusText] = useState<string>('Face OK');
  const [consecutiveNoFaceSeconds, setConsecutiveNoFaceSeconds] = useState<number>(0);
  const [stream, setStream] = useState<MediaStream | null>(null);
  const [lastFaceSampleAt, setLastFaceSampleAt] = useState<number | null>(null);
  const [nowTick, setNowTick] = useState<number>(() => Date.now());
  const startedAtRef = useRef<number>(Date.now());

  // Mutable refs for tracking in the staggered 300ms interval without closure capture issues
  const consecutiveRef = useRef<number>(0);
  const noFaceStartRef = useRef<number | null>(null);
  const multiFaceStartRef = useRef<number | null>(null);
  const multiFaceTrackerRef = useRef<MultiFaceTracker>(new MultiFaceTracker(5));
  const onViolationRef = useRef(onViolation);
  onViolationRef.current = onViolation;
  const onSensorDropRef = useRef(onSensorDrop);
  onSensorDropRef.current = onSensorDrop;

  // Reset trackers when detection is paused by warning gate
  useEffect(() => {
    if (isPaused) {
      consecutiveRef.current = 0;
      noFaceStartRef.current = null;
      multiFaceStartRef.current = null;
      setConsecutiveNoFaceSeconds(0);
      multiFaceTrackerRef.current.reset();
    }
  }, [isPaused]);

  // Initialize MediaPipe detector in background
  useEffect(() => {
    initMediaPipeDetector().catch(() => { });
  }, []);

  // Cancellation ref for StrictMode safety
  const isCancelledRef = useRef<boolean>(false);

  // Camera & Microphone start / restart logic
  const startCamera = useCallback(async () => {
    mediaSession.startSession();
    startedAtRef.current = Date.now();
    setLastFaceSampleAt(null);
    setCameraDenied(false);

    try {
      if (!navigator.mediaDevices?.getUserMedia) {
        throw new Error('navigator.mediaDevices.getUserMedia unavailable');
      }

      // Reuse primaryStream handed off from PreExamChecklistModal if live
      const existingPrimary = mediaSession.getPrimaryStream();
      const hasLiveVideo = existingPrimary?.getVideoTracks().some((t) => t.readyState === 'live') ?? false;
      const hasLiveAudio = existingPrimary?.getAudioTracks().some((t) => t.readyState === 'live') ?? false;

      const mediaStream =
        existingPrimary && hasLiveVideo && hasLiveAudio
          ? existingPrimary
          : await navigator.mediaDevices.getUserMedia({
              video: {
                width: { ideal: 1280 },
                height: { ideal: 720 },
                facingMode: 'user',
              },
              audio: true,
            });

      // StrictMode cancellation or unmount check (only stop newly created stream, never shared primary)
      if (isCancelledRef.current || !enabled || mediaSession.isSessionStopped()) {
        if (!existingPrimary || mediaStream !== existingPrimary) {
          mediaStream.getTracks().forEach((t) => t.stop());
        }
        return;
      }

      streamRef.current = mediaStream;
      setStream(mediaStream);
      mediaSession.setPrimaryStream(mediaStream);

      // Handle optical track ending mid-exam (unplugged, disabled, hardware disconnect)
      mediaStream.getVideoTracks().forEach((track) => {
        const handleEnded = () => {
          if (mediaSession.isSessionStopped()) return;
          setCameraActive(false);
          setCameraIssueReason('sensor_dropped');
          setCameraDenied(true);
          setDeniedDevice('camera');
          onSensorDropRef.current?.('camera');
        };
        track.onended = handleEnded;
      });

      // Handle microphone track ending mid-exam
      mediaStream.getAudioTracks().forEach((track) => {
        const handleEnded = () => {
          if (mediaSession.isSessionStopped()) return;
          setCameraActive(false);
          setCameraIssueReason('sensor_dropped');
          setCameraDenied(true);
          setDeniedDevice('microphone');
          onSensorDropRef.current?.('microphone');
        };
        track.onended = handleEnded;
      });

      if (videoRef.current) {
        mediaSession.registerVideo(videoRef.current);
        videoRef.current.srcObject = mediaStream;
        await videoRef.current.play().catch(() => { });
      }
      setCameraActive(true);
      setCameraDenied(false);
    } catch (err: unknown) {
      if (isCancelledRef.current || !enabled) return;

      console.warn('[FaceDetection] Camera / microphone initialization issue:', err);
      const error = err as { name?: string; message?: string };
      const errName = error?.name ?? '';
      const errStr = String(err).toLowerCase();

      setCameraActive(false);
      setCameraDenied(true);

      if (
        errName === 'NotAllowedError' ||
        errName === 'PermissionDeniedError' ||
        errName === 'SecurityError' ||
        errStr.includes('permission') ||
        errStr.includes('denied')
      ) {
        setCameraIssueReason('permission_denied');
      } else if (
        errName === 'NotReadableError' ||
        errName === 'TrackStartError' ||
        errName === 'AbortError'
      ) {
        setCameraIssueReason('device_busy');
      } else {
        setCameraIssueReason('not_found');
      }

      if (errStr.includes('audio') || errStr.includes('mic')) {
        setDeniedDevice('microphone');
      } else if (errStr.includes('video') || errStr.includes('camera')) {
        setDeniedDevice('camera');
      } else {
        setDeniedDevice('both');
      }
    }
  }, [enabled]);

  // Mount camera (do NOT call mediaSession.stopAll() on StrictMode unmount; StudentExamPage owns stopAll)
  useEffect(() => {
    isCancelledRef.current = false;
    if (enabled) {
      startCamera();
    } else {
      setCameraActive(false);
    }

    return () => {
      isCancelledRef.current = true;
    };
  }, [startCamera, enabled]);

  // Main Detection Loop: staggered interval (300ms) with timestamp-based continuous observation
  useEffect(() => {
    if (!enabled || !cameraActive || cameraDenied) {
      return;
    }

    let isRunning = false;

    const intervalId = setInterval(async () => {
      if (isPaused) {
        consecutiveRef.current = 0;
        noFaceStartRef.current = null;
        multiFaceStartRef.current = null;
        setConsecutiveNoFaceSeconds(0);
        multiFaceTrackerRef.current.reset();
        return;
      }
      if (isRunning) return;

      const video = videoRef.current;
      if (!video || video.readyState < 2) return;

      isRunning = true;
      try {
        const result: DetectionResult = await detectFacesInVideo(video);
      setLastFaceSampleAt(Date.now());
        const count = result.faceCount;

        setFaceCount(count);

        // Render bounding boxes onto overlay canvas
        if (canvasRef.current) {
          canvasRef.current.width = video.videoWidth || 320;
          canvasRef.current.height = video.videoHeight || 240;
          drawBoundingBoxesOnCanvas(
            canvasRef.current,
            video,
            result,
            consecutiveRef.current + (count === 0 ? 1 : 0)
          );
        }

        const now = Date.now();

        // Rule 1: 0 faces for 5 continuous seconds -> report NO_FACE
        if (count === 0) {
          multiFaceStartRef.current = null;
          multiFaceTrackerRef.current.reset();
          if (!noFaceStartRef.current) {
            noFaceStartRef.current = now;
          }
          const elapsedMs = now - noFaceStartRef.current;
          const currentCount = Math.min(5, Math.floor(elapsedMs / 1000) + 1);
          consecutiveRef.current = currentCount;
          setConsecutiveNoFaceSeconds(currentCount);
          setFaceOk(false);
          setStatusText(
            result.isCoveredOrDark
              ? 'LENS COVERED'
              : `NO FACE (${currentCount}/5s)`
          );

          if (elapsedMs >= 5000) {
            const snapshotPromise = captureWebcamSnapshotAsync(video, { violationCode: 'NO_FACE' })
              .then((s) => s || captureWebcamSnapshot(video));

            if (onViolationRef.current) {
              onViolationRef.current(
                'NO_FACE',
                {
                  consecutiveSeconds: currentCount,
                  reason: result.isCoveredOrDark
                    ? 'Webcam lens obscured/covered for 5 consecutive seconds'
                    : 'Candidate face absent from camera frame for 5 consecutive seconds',
                  averageLuminance: result.averageLuminance,
                  detector: result.detectorType,
                },
                snapshotPromise
              );
            }
            noFaceStartRef.current = null;
            consecutiveRef.current = 0;
            setConsecutiveNoFaceSeconds(0);
          }
        }
        // Rule 2: 2 or more faces -> 5-second continuous observation timer
        else if (count >= 2) {
          noFaceStartRef.current = null;
          consecutiveRef.current = 0;
          setConsecutiveNoFaceSeconds(0);
          setFaceOk(false);

          if (!multiFaceStartRef.current) {
            multiFaceStartRef.current = now;
          }
          const elapsedMs = now - multiFaceStartRef.current;
          const elapsedSec = Math.min(5, Math.floor(elapsedMs / 1000) + 1);
          setStatusText(`Checking... ${elapsedSec}s`);

          if (elapsedMs >= 5000) {
            const snapshotPromise = captureWebcamSnapshotAsync(video, {
              violationCode: 'MULTIPLE_FACES',
              boxes: result.faces,
            }).then((s) => s || captureWebcamSnapshot(video));

            if (onViolationRef.current) {
              onViolationRef.current(
                'MULTIPLE_FACES',
                {
                  faceCount: count,
                  consecutiveSeconds: 5,
                  reason: `Multiple faces (${count}) persisted for 5 continuous seconds in optical stream`,
                  detector: result.detectorType,
                  faces: result.faces,
                },
                snapshotPromise
              );
            }
            multiFaceStartRef.current = null;
          }
        }
        // Rule 3: Exactly 1 face -> Face OK, cancel any observation
        else {
          noFaceStartRef.current = null;
          multiFaceStartRef.current = null;
          consecutiveRef.current = 0;
          setConsecutiveNoFaceSeconds(0);
          multiFaceTrackerRef.current.reset();
          setFaceOk(true);
          setStatusText('Face OK: 1 Face Detected');
        }
      } catch (err) {
        console.warn('[FaceDetection] Detection iteration warning:', err);
      } finally {
        isRunning = false;
      }
    }, 300);

    mediaSession.registerInterval(intervalId);

    return () => {
      clearInterval(intervalId);
    };
  }, [enabled, cameraActive, cameraDenied, isPaused]);

  // 1s heartbeat staleness ticker so sensor states transition within 3s
  useEffect(() => {
    if (!enabled) return;
    const id = setInterval(() => setNowTick(Date.now()), 1000);
    return () => clearInterval(id);
  }, [enabled]);

  const hasLiveVideoTrack =
    Boolean(stream?.getVideoTracks().some((t) => t.readyState === 'live')) && cameraActive && !cameraDenied;

  const cameraHealth: SensorHealth = !enabled
    ? { state: 'unavailable', reason: 'Session inactive' }
    : cameraDenied
    ? {
        state: 'unavailable',
        reason:
          cameraIssueReason === 'permission_denied'
            ? 'Camera permission blocked'
            : cameraIssueReason === 'device_busy'
            ? 'Camera in use by another app'
            : cameraIssueReason === 'sensor_dropped'
            ? 'Camera disconnected mid-exam'
            : 'No camera device detected',
      }
    : !hasLiveVideoTrack
    ? nowTick - startedAtRef.current < DETECTOR_HEARTBEAT_STALE_MS
      ? { state: 'starting', reason: 'Initializing camera stream' }
      : { state: 'unavailable', reason: 'Camera stream offline' }
    : isPaused
    ? { state: 'paused', reason: 'Paused during active warning' }
    : { state: 'active', reason: 'Live camera stream active' };

  const faceFresh =
    lastFaceSampleAt !== null && nowTick - lastFaceSampleAt <= DETECTOR_HEARTBEAT_STALE_MS;

  const faceHealth: SensorHealth = !hasLiveVideoTrack
    ? cameraHealth.state === 'starting'
      ? { state: 'starting', reason: 'Waiting for camera stream' }
      : { state: 'unavailable', reason: cameraHealth.reason }
    : isPaused
    ? { state: 'paused', reason: 'Paused during active warning' }
    : faceFresh
    ? { state: 'active', reason: statusText }
    : nowTick - startedAtRef.current < DETECTOR_HEARTBEAT_STALE_MS
    ? { state: 'starting', reason: 'Starting face detector' }
    : { state: 'unavailable', reason: 'Face detector heartbeat timed out' };

  return {
    videoRef,
    canvasRef,
    stream,
    cameraActive,
    cameraDenied,
    cameraIssueReason,
    deniedDevice,
    cameraHealth,
    faceHealth,
    faceCount,
    faceOk,
    statusText,
    consecutiveNoFaceSeconds,
    multiFaceTracker: multiFaceTrackerRef.current,
    startCamera,
    retryCamera: startCamera,
  };
}

