import { useEffect, useRef, useState } from 'react';
import { AudioVoiceDetector } from '../utils/voiceDetector';
import { captureWebcamSnapshot, captureWebcamSnapshotAsync } from '../utils/faceDetector';
import { DETECTOR_HEARTBEAT_STALE_MS, type SensorHealth } from '../proctoring/sensorHealth';

interface UseVoiceDetectionOptions {
  stream: MediaStream | null;
  videoRef: React.RefObject<HTMLVideoElement | null>;
  enabled?: boolean;
  isPaused?: boolean;
  onViolation?: (
    code: 'VOICE_DETECTED',
    evidenceMeta: Record<string, unknown>,
    snapshot?: Promise<string | null> | string | null
  ) => void;
}

export function useVoiceDetection({
  stream,
  videoRef,
  enabled = true,
  isPaused = false,
  onViolation,
}: UseVoiceDetectionOptions) {
  const [micLevel, setMicLevel] = useState<number>(0);
  const [isCalibrating, setIsCalibrating] = useState<boolean>(true);
  const [isSpeaking, setIsSpeaking] = useState<boolean>(false);
  const [audioError, setAudioError] = useState<string | null>(null);
  const [lastAudioSampleAt, setLastAudioSampleAt] = useState<number | null>(null);
  const [nowTick, setNowTick] = useState<number>(() => Date.now());
  const startedAtRef = useRef<number>(Date.now());

  const detectorRef = useRef<AudioVoiceDetector | null>(null);
  const onViolationRef = useRef(onViolation);
  onViolationRef.current = onViolation;

  // 1s staleness ticker
  useEffect(() => {
    if (!enabled) return;
    const id = setInterval(() => setNowTick(Date.now()), 1000);
    return () => clearInterval(id);
  }, [enabled]);

  // Initialize and attach AudioVoiceDetector to media stream
  useEffect(() => {
    if (!enabled || !stream) {
      setLastAudioSampleAt(null);
      if (detectorRef.current) {
        detectorRef.current.stop();
        detectorRef.current = null;
      }
      return;
    }

    const audioTracks = stream.getAudioTracks();
    const liveAudio = audioTracks.some((t) => t.readyState === 'live');
    if (audioTracks.length === 0 || !liveAudio) {
      setAudioError('No live microphone track');
      return;
    }

    startedAtRef.current = Date.now();
    setAudioError(null);

    const detector = new AudioVoiceDetector({
      onLevelUpdate: (level, calibrating, speaking) => {
        setLastAudioSampleAt(Date.now());
        setMicLevel(Math.min(1, Math.max(0, level * 5))); // scale for meter visibility
        setIsCalibrating(calibrating);
        setIsSpeaking(speaking);
      },
      onViolation: async (meta) => {
        const video = videoRef.current;
        const snapshotPromise = video
          ? captureWebcamSnapshotAsync(video, { violationCode: 'VOICE_DETECTED' })
              .then((s) => s || captureWebcamSnapshot(video))
          : null;
        if (onViolationRef.current) {
          onViolationRef.current(
            'VOICE_DETECTED',
            {
              ...meta,
              reason: 'Sustained speech detected on microphone (>= 4s in 6s window)',
            },
            snapshotPromise
          );
        }
      },
    });

    detectorRef.current = detector;

    detector
      .start(stream)
      .then(() => {
        setAudioError(null);
      })
      .catch((err) => {
        console.warn('[VoiceDetection] Failed to start audio detector:', err);
        setAudioError(err instanceof Error ? err.message : 'Microphone analysis failed');
      });

    return () => {
      detector.stop();
      if (detectorRef.current === detector) {
        detectorRef.current = null;
      }
    };
  }, [enabled, stream, videoRef]);

  // Handle pause / resume synchronization from warning gate
  useEffect(() => {
    if (!detectorRef.current) return;
    if (isPaused) {
      detectorRef.current.pause();
      setIsSpeaking(false);
    } else {
      detectorRef.current.resume();
    }
  }, [isPaused]);

  const hasLiveAudio = Boolean(stream?.getAudioTracks().some((t) => t.readyState === 'live'));
  const audioFresh =
    lastAudioSampleAt !== null && nowTick - lastAudioSampleAt <= DETECTOR_HEARTBEAT_STALE_MS;

  const micHealth: SensorHealth = !enabled
    ? { state: 'unavailable', reason: 'Session inactive' }
    : audioError
    ? { state: 'unavailable', reason: audioError }
    : !hasLiveAudio
    ? nowTick - startedAtRef.current < DETECTOR_HEARTBEAT_STALE_MS
      ? { state: 'starting', reason: 'Initializing microphone' }
      : { state: 'unavailable', reason: 'Microphone offline' }
    : isPaused
    ? { state: 'paused', reason: 'Paused during active warning' }
    : audioFresh
    ? { state: 'active', reason: isSpeaking ? 'Speech detected' : 'On-device audio active' }
    : nowTick - startedAtRef.current < DETECTOR_HEARTBEAT_STALE_MS
    ? { state: 'starting', reason: 'Starting audio detector' }
    : { state: 'unavailable', reason: 'Audio detector heartbeat timed out' };

  return {
    micOk: micHealth.state === 'active' && !isSpeaking,
    micHealth,
    micLevel,
    isCalibrating,
    isSpeaking,
    audioError,
  };
}
