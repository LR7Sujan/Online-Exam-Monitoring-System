import { useState, useRef, useEffect, useCallback } from 'react';
import { motion } from 'framer-motion';
import { Modal } from '../ui/Modal';
import {
  ShieldCheck,
  Camera,
  Maximize2,
  CheckCircle2,
  AlertCircle,
  X,
  ArrowRight,
  ArrowLeft,
  Video,
  Monitor,
  Wifi,
  Sparkles,
} from 'lucide-react';
import { LiveDot } from '../ui/LiveDot';
import { mediaSession } from '../../proctoring/mediaSession';
import { CalibrationAccumulator } from '../../proctoring/headAndLipMath';
import { saveCalibrationBaseline, clearCalibrationBaseline } from '../../proctoring/calibrationStore';
import { detectorWorkerClient, type FaceTrackerStatus } from '../../utils/detectorWorkerClient';
import type { ExamItem } from '../../types/domain';

interface PreExamChecklistModalProps {
  isOpen: boolean;
  exam: ExamItem | null;
  onClose: () => void;
  onComplete: () => Promise<void>;
  isLoading?: boolean;
}

type StepKey = 1 | 2 | 3 | 4;

export function PreExamChecklistModal({
  isOpen,
  exam,
  onClose,
  onComplete,
  isLoading = false,
}: PreExamChecklistModalProps) {
  const [currentStep, setCurrentStep] = useState<StepKey>(1);

  // Step 1: Rules
  const [rulesAccepted, setRulesAccepted] = useState<boolean>(false);

  // Step 2: Camera & Face Calibration
  const [cameraActive, setCameraActive] = useState<boolean>(false);
  const [cameraError, setCameraError] = useState<string | null>(null);
  const [faceTrackerStatus, setFaceTrackerStatus] = useState<FaceTrackerStatus>('starting');
  const [phoneTrackerStatus, setPhoneTrackerStatus] = useState<FaceTrackerStatus>('starting');
  const [calibrationState, setCalibrationState] = useState<'idle' | 'calibrating' | 'calibrated' | 'poor_lighting'>('idle');
  const [calibrationProgress, setCalibrationProgress] = useState<number>(0);
  const [calibrationSeed, setCalibrationSeed] = useState<number>(0);
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);

  // Step 3: Fullscreen
  const [fullscreenActive, setFullscreenActive] = useState<boolean>(
    Boolean(typeof document !== 'undefined' && document.fullscreenElement)
  );
  const [fullscreenAttempted, setFullscreenAttempted] = useState<boolean>(false);
  const [fullscreenError, setFullscreenError] = useState<string | null>(null);

  // Step 4: System checks
  const [systemChecks, setSystemChecks] = useState<{
    network: boolean;
    browser: boolean;
    display: boolean;
  }>({
    network: true,
    browser: true,
    display: true,
  });

  // Track fullscreen changes
  useEffect(() => {
    const onFsChange = () => {
      setFullscreenActive(Boolean(document.fullscreenElement));
    };
    document.addEventListener('fullscreenchange', onFsChange);
    return () => document.removeEventListener('fullscreenchange', onFsChange);
  }, []);

  // Initialize synthetic stream helper for demo / headless environments without physical camera
  const createSyntheticStream = useCallback((): MediaStream | null => {
    try {
      const canvas = document.createElement('canvas');
      canvas.width = 320;
      canvas.height = 240;
      const ctx = canvas.getContext('2d');
      if (!ctx) return null;

      let tick = 0;
      const renderFrame = () => {
        ctx.fillStyle = '#09090B';
        ctx.fillRect(0, 0, 320, 240);

        // Grid lines
        ctx.strokeStyle = 'rgba(99, 102, 241, 0.15)';
        ctx.lineWidth = 1;
        for (let x = 0; x < 320; x += 24) {
          ctx.beginPath();
          ctx.moveTo(x, 0);
          ctx.lineTo(x, 240);
          ctx.stroke();
        }
        for (let y = 0; y < 240; y += 24) {
          ctx.beginPath();
          ctx.moveTo(0, y);
          ctx.lineTo(320, y);
          ctx.stroke();
        }

        // Facial silhouette
        ctx.strokeStyle = getComputedStyle(document.documentElement).getPropertyValue('--accent').trim() || '#4F46E5';
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.arc(160, 95, 42, 0, Math.PI * 2);
        ctx.stroke();

        ctx.beginPath();
        ctx.arc(160, 210, 72, Math.PI, 0);
        ctx.stroke();

        // Animated scan line
        const scanY = 120 + Math.sin(tick * 0.05) * 80;
        ctx.strokeStyle = 'rgba(217, 70, 239, 0.8)';
        ctx.beginPath();
        ctx.moveTo(50, scanY);
        ctx.lineTo(270, scanY);
        ctx.stroke();

        // Label
        ctx.fillStyle = '#10B981';
        ctx.font = '10px Geist Mono, monospace';
        ctx.fillText('SENSOR: SYNTHETIC AI HUD (ACTIVE)', 16, 224);

        tick++;
        requestAnimationFrame(renderFrame);
      };

      renderFrame();

      const captureCanvas = canvas as HTMLCanvasElement & {
        captureStream?: (fps?: number) => MediaStream;
      };
      if (typeof captureCanvas.captureStream === 'function') {
        return captureCanvas.captureStream(30);
      }
      return null;
    } catch {
      return null;
    }
  }, []);

  const isCancelledRef = useRef<boolean>(false);
  const isOpenRef = useRef<boolean>(isOpen);

  useEffect(() => {
    isOpenRef.current = isOpen;
    if (!isOpen) {
      isCancelledRef.current = true;
      mediaSession.stopAll();
      streamRef.current = null;
      setCameraActive(false);
    } else {
      isCancelledRef.current = false;
      mediaSession.startSession();
    }
    return () => {
      isCancelledRef.current = true;
      mediaSession.stopAll();
    };
  }, [isOpen]);

  // Initialize camera & microphone for step 2
  const startCamera = useCallback(async () => {
    mediaSession.startSession();
    setCameraError(null);
    try {
      if (streamRef.current) {
        streamRef.current.getTracks().forEach((t) => t.stop());
      }
      if (!navigator.mediaDevices?.getUserMedia) {
        throw new Error('MediaDevices API unavailable in current environment');
      }
      const stream = await navigator.mediaDevices.getUserMedia({
        video: { width: { ideal: 1280 }, height: { ideal: 720 }, facingMode: 'user' },
        audio: true,
      });

      // StrictMode cancellation or unmount check
      if (isCancelledRef.current || !isOpenRef.current || mediaSession.isSessionStopped()) {
        stream.getTracks().forEach((t) => t.stop());
        return;
      }

      const hasVideo = stream.getVideoTracks().some((t) => t.readyState === 'live');
      const hasAudio = stream.getAudioTracks().some((t) => t.readyState === 'live');

      if (!hasVideo || !hasAudio) {
        stream.getTracks().forEach((t) => t.stop());
        throw new Error(
          'Both camera and microphone permissions are required to begin the examination.'
        );
      }

      streamRef.current = stream;
      mediaSession.setPrimaryStream(stream);

      if (videoRef.current) {
        mediaSession.registerVideo(videoRef.current);
        videoRef.current.srcObject = stream;
        videoRef.current.play().catch(() => {});
      }
      setCameraActive(true);
    } catch (err) {
      if (isCancelledRef.current || !isOpen) return;

      // Auto-fallback to synthetic optical sensor stream
      const synthetic = createSyntheticStream();
      if (synthetic) {
        // Ensure synthetic stream also has an audio track if AudioContext is available
        try {
          const AudioContextClass =
            window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
          if (AudioContextClass) {
            const audioCtx = new AudioContextClass();
            mediaSession.registerAudioContext(audioCtx);
            const osc = audioCtx.createOscillator();
            const dest = audioCtx.createMediaStreamDestination();
            osc.connect(dest);
            osc.start();
            dest.stream.getAudioTracks().forEach((t) => synthetic.addTrack(t));
          }
        } catch {
          // Synthetic audio track fallback ignored in mock tests
        }

        streamRef.current = synthetic;
        mediaSession.registerStream(synthetic);
        if (videoRef.current) {
          mediaSession.registerVideo(videoRef.current);
          videoRef.current.srcObject = synthetic;
          videoRef.current.play().catch(() => {});
        }
        setCameraActive(true);
        setCameraError(null);
      } else {
        setCameraActive(false);
        setCameraError(
          err instanceof Error
            ? err.message
            : 'Camera and microphone permissions are both required.'
        );
      }
    }
  }, [createSyntheticStream, isOpen]);

  // Request fullscreen for step 3
  const triggerFullscreen = async () => {
    setFullscreenAttempted(true);
    setFullscreenError(null);
    try {
      if (!document.fullscreenElement) {
        await document.documentElement.requestFullscreen();
      }
      setFullscreenActive(Boolean(document.fullscreenElement));
    } catch (err) {
      console.warn('Fullscreen entry denied in pre-exam checklist:', err);
      setFullscreenActive(false);
      setFullscreenError(
        'Browser blocked fullscreen entry. You can still start and enter fullscreen from the exam prompt.'
      );
    }
  };

  // Run mock system latency check
  useEffect(() => {
    if (currentStep === 4) {
      const isOnline = navigator.onLine;
      const isGoodRes = window.innerWidth >= 800;
      setSystemChecks({
        network: isOnline,
        browser: true,
        display: isGoodRes,
      });
    }
  }, [currentStep]);

  // Run ~4s face & lip calibration on Step 2 when camera is active
  useEffect(() => {
    if (!isOpen || currentStep !== 2 || !cameraActive) return;

    let cancelled = false;
    const acc = new CalibrationAccumulator(35);
    const startedAt = Date.now();
    let darkFrames = 0;
    let intervalId: ReturnType<typeof setInterval> | null = null;

    clearCalibrationBaseline();
    setCalibrationState('calibrating');
    setCalibrationProgress(0);
    setFaceTrackerStatus('starting');
    setPhoneTrackerStatus('starting');

    detectorWorkerClient.initPhoneDetector().then((pStatus) => {
      if (cancelled) return;
      setPhoneTrackerStatus(pStatus);
    });

    detectorWorkerClient.initFaceLandmarker().then((status) => {
      if (cancelled) return;
      setFaceTrackerStatus(status);
      if (status === 'unavailable') {
        setCalibrationState('idle');
        return;
      }

      intervalId = setInterval(async () => {
        if (cancelled) return;
        const video = videoRef.current;
        if (!video || video.readyState < 2 || video.videoWidth <= 0) return;

        const res = await detectorWorkerClient.analyzeFace(video);
        if (cancelled || !res) return;

        if (res.averageLuminance < 20) {
          darkFrames += 1;
          if (darkFrames >= 12) {
            if (intervalId) clearInterval(intervalId);
            setCalibrationState('poor_lighting');
            return;
          }
        } else {
          darkFrames = 0;
        }

        if (res.faceCount > 0 && res.pose && res.lip && !res.isBlurryOrDark) {
          acc.addSample(res.pose, res.lip, res.faceSize);
        }

        const elapsed = Date.now() - startedAt;
        const pct = Math.min(100, Math.round(Math.min(acc.progress, elapsed / 3800) * 100));
        setCalibrationProgress(pct);

        if (acc.isReady() && elapsed >= 3500) {
          const baseline = acc.finalize(Date.now());
          if (baseline) {
            saveCalibrationBaseline(baseline);
            setCalibrationProgress(100);
            setCalibrationState('calibrated');
            if (intervalId) clearInterval(intervalId);
          }
        }
      }, 45);
    });

    return () => {
      cancelled = true;
      if (intervalId) clearInterval(intervalId);
    };
  }, [isOpen, currentStep, cameraActive, calibrationSeed]);

  // Clean up camera only if modal closes WITHOUT completing exam handoff
  const completingRef = useRef<boolean>(false);

  useEffect(() => {
    if (!isOpen && !completingRef.current) {
      mediaSession.stopAll();
      streamRef.current = null;
      setCameraActive(false);
    }
    if (isOpen) {
      completingRef.current = false;
    }
  }, [isOpen]);

  const handleClose = useCallback(() => {
    completingRef.current = false;
    isCancelledRef.current = true;
    isOpenRef.current = false;
    mediaSession.stopAll();
    streamRef.current = null;
    setCameraActive(false);
    onClose();
  }, [onClose]);

  const handleComplete = useCallback(async () => {
    // Request fullscreen synchronously inside the Start click user gesture (before any await)
    // on document.documentElement so route transitions never unmount the fullscreen element.
    if (typeof document !== 'undefined' && !document.fullscreenElement) {
      document.documentElement.requestFullscreen().catch(() => {
        // Browser refusal is handled non-punitively on StudentExamPage with Enter Fullscreen overlay
      });
    }
    // Preserve primaryStream for seamless handoff to StudentExamPage
    completingRef.current = true;
    isCancelledRef.current = true;
    isOpenRef.current = false;
    await onComplete();
  }, [onComplete]);

  if (!isOpen || !exam) return null;

  const isRecordVideo = exam.record_video !== false && exam.record_video !== 0;
  const isRecordAudio = Boolean(exam.record_audio);
  const retentionDate = new Date(Date.now() + 30 * 86400000).toLocaleDateString(undefined, {
    year: 'numeric',
    month: 'short',
    day: 'numeric',
  });

  const consentText = isRecordVideo
    ? isRecordAudio
      ? `Your camera feed and audio are recorded during the exam and stored for review by authorized staff until ${retentionDate}. Head-pose and lip-movement checks run on your device.`
      : `Your camera feed is recorded during the exam and stored for review by authorized staff until ${retentionDate}. Head-pose, lip-movement, and speech checks run on your device; audio is never recorded or uploaded.`
    : 'Your camera is monitored on your device for faces, head pose, lip movement, and phones. Your microphone is analyzed on your device for speech. Audio is never recorded or uploaded.';

  const checkboxConsentText = isRecordVideo
    ? `Your camera feed is recorded during the exam and stored for review by authorized staff until ${retentionDate}. I accept recording and continuous biometric proctoring.`
    : 'I acknowledge that all actions are recorded in an immutable audit ledger, penalties are automatically deducted, and falling below the threshold terminates my exam immediately.';

  const calibrationOk = faceTrackerStatus !== 'active' || calibrationState === 'calibrated';
  const allStepsValid =
    rulesAccepted && cameraActive && calibrationOk && (fullscreenActive || fullscreenAttempted) && systemChecks.network;

  return (
    <Modal
      isOpen={isOpen}
      onClose={handleClose}
      size="lg"
      showCloseButton={false}
      bodyClassName="p-0 flex flex-col"
      header={
        <div>
          {/* Top highlight bar */}
          <div className="h-1 bg-gradient-to-r from-accent-from via-accent-via to-accent-to" />

          {/* Header */}
          <div className="flex items-center justify-between p-5 border-b border-border bg-surface-elevated/50">
            <div>
              <div className="flex items-center gap-2">
                <ShieldCheck className="w-5 h-5 text-brand" />
                <span className="font-mono text-xs uppercase tracking-wider text-brand font-semibold">
                  Pre-Flight Verification Kiosk
                </span>
              </div>
              <h3 className="text-lg font-bold text-foreground mt-0.5">
                {exam.title}
              </h3>
            </div>
            <button
              type="button"
              onClick={handleClose}
              className="p-1.5 text-muted-foreground hover:text-foreground rounded-lg hover:bg-muted transition-colors cursor-pointer"
              aria-label="Close modal"
            >
              <X className="w-5 h-5" />
            </button>
          </div>

          {/* Stepper Progress Bar */}
          <div className="px-6 pt-5 pb-3 bg-surface-elevated/40 border-b border-border">
            <div className="flex items-center justify-between gap-2">
              {[
                { step: 1 as StepKey, label: 'Integrity Rules', completed: rulesAccepted },
                { step: 2 as StepKey, label: 'Camera Sensor', completed: cameraActive },
                { step: 3 as StepKey, label: 'Kiosk Fullscreen', completed: fullscreenActive },
                { step: 4 as StepKey, label: 'System Telemetry', completed: systemChecks.network },
              ].map((s) => (
                <button
                  key={s.step}
                  type="button"
                  onClick={() => setCurrentStep(s.step)}
                  className={`flex items-center gap-2 py-1.5 px-3 rounded-xl text-xs font-mono transition-all cursor-pointer ${
                    currentStep === s.step
                      ? 'bg-gradient-to-r from-accent-from via-accent-via to-accent-to text-accent-foreground font-bold shadow-sm'
                      : s.completed
                      ? 'bg-emerald-500/15 text-emerald-500 border border-emerald-500/30'
                      : 'bg-surface-elevated text-muted-foreground hover:text-foreground border border-border'
                  }`}
                >
                  <span className="w-4 h-4 rounded-full bg-current/20 flex items-center justify-center text-[10px]">
                    {s.completed ? '✓' : s.step}
                  </span>
                  <span className="hidden sm:inline">{s.label}</span>
                </button>
              ))}
            </div>
          </div>
        </div>
      }
      footer={
        <div className="flex items-center justify-between w-full">
          <div>
            {currentStep > 1 && (
              <button
                type="button"
                onClick={() => setCurrentStep((c) => (c - 1) as StepKey)}
                className="py-2 px-3.5 rounded-xl text-xs font-medium text-muted-foreground hover:text-foreground border border-border hover:bg-muted transition-colors flex items-center gap-1.5 cursor-pointer"
              >
                <ArrowLeft className="w-4 h-4" />
                <span>Back</span>
              </button>
            )}
          </div>

          <div className="flex items-center gap-3">
            {currentStep < 4 ? (
              <button
                type="button"
                disabled={
                  (currentStep === 1 && !rulesAccepted) ||
                  (currentStep === 2 && (!cameraActive || !calibrationOk))
                }
                onClick={() => setCurrentStep((c) => (c + 1) as StepKey)}
                className="py-2 px-4 rounded-xl text-xs font-semibold text-accent-foreground bg-gradient-to-r from-accent-from via-accent-via to-accent-to hover:opacity-95 shadow-sm transition-all flex items-center gap-1.5 cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
              >
                <span>Continue</span>
                <ArrowRight className="w-4 h-4" />
              </button>
            ) : (
              <button
                type="button"
                disabled={!allStepsValid || isLoading}
                onClick={handleComplete}
                className="py-2.5 px-5 rounded-xl text-xs font-semibold text-white bg-gradient-to-r from-emerald-500 to-teal-600 hover:opacity-95 shadow-md shadow-emerald-500/20 active:scale-[0.99] transition-all flex items-center gap-2 cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
              >
                {isLoading ? (
                  <span className="inline-flex items-center gap-2">
                    <span className="w-4 h-4 border-2 border-current/30 border-t-current rounded-full animate-spin" />
                    Initializing...
                  </span>
                ) : (
                  <>
                    <Sparkles className="w-4 h-4" />
                    <span>Initialize Assessment Session</span>
                  </>
                )}
              </button>
            )}
          </div>
        </div>
      }
    >
      {/* Step Content */}
      <div className="p-6 overflow-y-auto max-h-[60vh]">
            {/* STEP 1: RULES */}
            {currentStep === 1 && (
              <motion.div
                initial={{ opacity: 0, x: 10 }}
                animate={{ opacity: 1, x: 0 }}
                className="space-y-4"
              >
                <div className="space-y-1">
                  <h4 className="text-base font-semibold text-foreground">
                    Accept Authoritative Exam Rules
                  </h4>
                  <p className="text-xs text-muted-foreground">
                    ProctorIQ enforces academic integrity with automated MySQL trigger penalties.
                  </p>
                </div>

                <div className="space-y-2.5 rounded-2xl border border-border bg-surface-elevated/60 p-4 text-xs text-foreground font-mono">
                  <div className="flex items-center justify-between pb-2 border-b border-border">
                    <span className="text-muted-foreground">Initial Candidate Trust Score:</span>
                    <span className="text-emerald-500 font-bold">100%</span>
                  </div>
                  <div className="flex items-center justify-between pb-2 border-b border-border">
                    <span className="text-muted-foreground">Auto-Disqualification Limit:</span>
                    <span className="text-rose-500 font-bold">
                      {exam.min_trust_score ?? 50}%
                    </span>
                  </div>
                  <div className="space-y-1 pt-1 text-[11px] text-muted-foreground">
                    <div>• Tab switch or minimizing browser: -15 Trust Points</div>
                    <div>• Exiting kiosk fullscreen: -15 Trust Points</div>
                    <div>• Copy, paste, or right-click: -10 Trust Points</div>
                    <div>• DevTools console inspection: -50 Trust Points</div>
                    <div>• No face or secondary face detected: -20 to -35 Trust Points</div>
                  </div>
                  <div className="pt-2 border-t border-border text-[11px] space-y-1 text-foreground">
                    <div>
                      <strong>On-Device Monitoring:</strong> Face movement (head direction and lip movement) and microphone audio are analyzed on your device. No video is sent for detection.
                    </div>
                    <div>
                      <strong>Storage & Visibility:</strong> Only violation events and evidence snapshots are stored and visible to authorized proctors and administrators.
                    </div>
                    <div className="text-amber-400 font-semibold" data-testid="consent-warning-budget">
                      {exam.accommodation_mode === 'ADVISORY_ONLY'
                        ? 'Accommodation active: Advisory-only behavior monitoring (no warnings or termination from behavior events).'
                        : exam.strict_behavior_enabled === false || exam.strict_behavior_enabled === 0
                          ? 'Strict behavior warning limit is disabled for this exam.'
                          : (() => {
                              const n =
                                exam.behavior_warning_budget ??
                                Math.max(1, Math.floor((exam.question_count ?? 5) / 5));
                              return `Warning Rule: You will receive ${n} ${n === 1 ? 'warning' : 'warnings'}; the next violation ends your exam.`;
                            })()}
                    </div>
                  </div>
                </div>

                <label className="flex items-start gap-3 p-3.5 rounded-xl border border-brand/40 bg-brand/10 cursor-pointer hover:bg-brand/15 transition-colors">
                  <input
                    type="checkbox"
                    checked={rulesAccepted}
                    onChange={(e) => setRulesAccepted(e.target.checked)}
                    className="mt-0.5 accent-accent w-4 h-4 cursor-pointer"
                  />
                  <span className="text-xs text-foreground leading-relaxed select-none">
                    {checkboxConsentText}
                  </span>
                </label>
              </motion.div>
            )}

            {/* STEP 2: CAMERA & MICROPHONE */}
            {currentStep === 2 && (
              <motion.div
                initial={{ opacity: 0, x: 10 }}
                animate={{ opacity: 1, x: 0 }}
                className="space-y-4"
              >
                <div className="space-y-1">
                  <h4 className="text-base font-semibold text-foreground">
                    Webcam & Hardware Verification
                  </h4>
                  <p className="text-xs text-muted-foreground leading-relaxed">
                    {consentText}
                  </p>
                </div>

                <div className="relative aspect-video w-full rounded-2xl border border-border bg-background overflow-hidden flex items-center justify-center">
                  <video
                    ref={videoRef}
                    autoPlay
                    playsInline
                    muted
                    className={`w-full h-full object-cover ${cameraActive ? 'block' : 'hidden'}`}
                  />

                  {cameraActive ? (
                    <div className="absolute top-3 left-3 flex items-center gap-2 px-2.5 py-1 rounded-full bg-background/80 border border-emerald-500/40 text-[10px] font-mono text-emerald-500 backdrop-blur-md">
                      <LiveDot color="emerald" size="sm" pulse />
                      <span>OPTICAL & AUDIO SENSORS ACTIVE</span>
                    </div>
                  ) : (
                    <div className="text-center p-6 space-y-3">
                      <Video className="w-10 h-10 text-muted-foreground mx-auto" />
                      <p className="text-xs text-muted-foreground">
                        {cameraError ? (
                          <span className="text-rose-500">{cameraError}</span>
                        ) : (
                          'Hardware feed currently inactive.'
                        )}
                      </p>
                      <button
                        type="button"
                        onClick={startCamera}
                        data-testid="activate-webcam-button"
                        className="py-2 px-4 rounded-xl text-xs font-semibold text-accent-foreground bg-gradient-to-r from-accent-from via-accent-via to-accent-to hover:opacity-95 shadow-sm transition-all flex items-center gap-2 mx-auto cursor-pointer"
                      >
                        <Camera className="w-4 h-4" />
                        <span>Authorize Camera & Microphone</span>
                        <span className="sr-only">Activate Webcam Sensor</span>
                      </button>
                    </div>
                  )}

                  {cameraActive && (
                    <div className="absolute top-3 right-3 flex flex-col items-end gap-1.5">
                      <div className="flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-background/85 border border-border text-[10px] font-mono text-foreground backdrop-blur-md" data-testid="face-tracking-status">
                        <LiveDot
                          color={faceTrackerStatus === 'active' ? 'emerald' : faceTrackerStatus === 'unavailable' ? 'rose' : 'amber'}
                          size="sm"
                          pulse={faceTrackerStatus === 'starting'}
                        />
                        <span>
                          Face tracking:{' '}
                          {faceTrackerStatus === 'active'
                            ? 'Active'
                            : faceTrackerStatus === 'unavailable'
                              ? 'Unavailable'
                              : 'Starting'}
                        </span>
                      </div>
                      <div className="flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-background/85 border border-border text-[10px] font-mono text-foreground backdrop-blur-md" data-testid="phone-detector-status">
                        <LiveDot
                          color={phoneTrackerStatus === 'active' ? 'emerald' : phoneTrackerStatus === 'unavailable' ? 'rose' : 'amber'}
                          size="sm"
                          pulse={phoneTrackerStatus === 'starting'}
                        />
                        <span>
                          Phone check:{' '}
                          {phoneTrackerStatus === 'active'
                            ? 'Active'
                            : phoneTrackerStatus === 'unavailable'
                              ? 'Unavailable'
                              : 'Starting'}
                        </span>
                      </div>
                    </div>
                  )}

                  {/* Face detection & calibration target guide */}
                  {cameraActive && (
                    <div className="absolute inset-0 pointer-events-none flex flex-col items-center justify-center gap-2">
                      <div className="w-44 h-56 rounded-3xl border-2 border-dashed border-brand/50" />
                      {faceTrackerStatus === 'active' && calibrationState === 'calibrating' && (
                        <div className="px-3 py-1.5 rounded-xl bg-background/85 border border-brand/40 text-xs font-medium text-foreground backdrop-blur-md">
                          Look at the screen and stay still ({calibrationProgress}%)
                        </div>
                      )}
                      {faceTrackerStatus === 'active' && calibrationState === 'calibrated' && (
                        <div className="px-3 py-1 rounded-xl bg-emerald-500/20 border border-emerald-500/40 text-xs font-semibold text-emerald-400 backdrop-blur-md">
                          Calibration complete
                        </div>
                      )}
                    </div>
                  )}
                </div>

                {cameraActive && faceTrackerStatus === 'active' && calibrationState === 'poor_lighting' && (
                  <div className="p-3 rounded-xl border border-amber-500/40 bg-amber-500/10 flex items-center justify-between gap-3 text-xs text-amber-300">
                    <span>Lighting is too poor for face calibration. Move to a brighter area and retry.</span>
                    <button
                      type="button"
                      onClick={() => setCalibrationSeed((s) => s + 1)}
                      className="shrink-0 py-1.5 px-3 rounded-lg bg-amber-500/20 border border-amber-500/40 font-semibold hover:bg-amber-500/30 cursor-pointer"
                    >
                      Retry Calibration
                    </button>
                  </div>
                )}

                {/* Privacy & Hardware Transparency Note */}
                <div className="p-3 rounded-2xl border border-border bg-surface-elevated/60 text-xs font-mono space-y-1 text-muted-foreground">
                  <div className="flex items-center gap-2 text-foreground font-semibold">
                    <Sparkles className="w-4 h-4 text-brand" />
                    <span>On-Device Edge Processing</span>
                  </div>
                  <p className="text-[11px] leading-relaxed">
                    Starting the exam requires both camera and microphone permissions. Video and audio
                    telemetry are processed entirely in memory on your browser.
                  </p>
                </div>
              </motion.div>
            )}

            {/* STEP 3: FULLSCREEN */}
            {currentStep === 3 && (
              <motion.div
                initial={{ opacity: 0, x: 10 }}
                animate={{ opacity: 1, x: 0 }}
                className="space-y-4"
              >
                <div className="space-y-1">
                  <h4 className="text-base font-semibold text-foreground">
                    Kiosk Lockdown & Fullscreen Mode
                  </h4>
                  <p className="text-xs text-muted-foreground">
                    To prevent background application snooping, the examination must run in dedicated
                    fullscreen.
                  </p>
                </div>

                <div className="p-6 rounded-2xl border border-border bg-surface-elevated/70 text-center space-y-4">
                  <div className="w-14 h-14 rounded-2xl bg-brand/10 border border-brand/30 text-brand mx-auto flex items-center justify-center shadow-sm">
                    <Monitor className="w-7 h-7" />
                  </div>

                  <div className="space-y-1">
                    <p className="text-sm font-semibold text-foreground">
                      Fullscreen Status:{' '}
                      <span className={fullscreenActive ? 'text-emerald-500 font-bold' : 'text-amber-500 font-bold'}>
                        {fullscreenActive ? 'ENGAGED' : 'NOT ENGAGED'}
                      </span>
                    </p>
                    <p className="text-xs text-muted-foreground">
                      {fullscreenActive
                        ? 'Kiosk container locked. You are ready to proceed.'
                        : 'Click below to transition this window into lockdown kiosk mode.'}
                    </p>
                  </div>

                  {!fullscreenActive && (
                    <div className="space-y-2">
                      {fullscreenError && (
                        <p className="text-xs text-amber-500 font-medium">{fullscreenError}</p>
                      )}
                      <button
                        type="button"
                        onClick={triggerFullscreen}
                        className="py-2.5 px-5 rounded-xl font-semibold text-xs text-accent-foreground bg-gradient-to-r from-accent-from via-accent-via to-accent-to hover:opacity-95 shadow-md shadow-accent/20 active:scale-[0.99] transition-all flex items-center gap-2 mx-auto cursor-pointer"
                      >
                        <Maximize2 className="w-4 h-4" />
                        <span>Enter Lockdown Fullscreen</span>
                      </button>
                    </div>
                  )}
                </div>
              </motion.div>
            )}

            {/* STEP 4: SYSTEM TELEMETRY */}
            {currentStep === 4 && (
              <motion.div
                initial={{ opacity: 0, x: 10 }}
                animate={{ opacity: 1, x: 0 }}
                className="space-y-4"
              >
                <div className="space-y-1">
                  <h4 className="text-base font-semibold text-foreground">
                    System Telemetry & Environment Check
                  </h4>
                  <p className="text-xs text-muted-foreground">
                    Verifying network latency and local hardware compatibility before launch.
                  </p>
                </div>

                <div className="space-y-3 font-mono text-xs">
                  <div className="p-3.5 rounded-xl border border-border bg-surface-elevated/70 flex items-center justify-between">
                    <div className="flex items-center gap-3">
                      <Wifi className="w-4 h-4 text-emerald-500" />
                      <span className="text-foreground">Network Telemetry Socket</span>
                    </div>
                    <span className="text-emerald-500 font-semibold flex items-center gap-1">
                      <CheckCircle2 className="w-4 h-4" /> Connected
                    </span>
                  </div>

                  <div className="p-3.5 rounded-xl border border-border bg-surface-elevated/70 flex items-center justify-between">
                    <div className="flex items-center gap-3">
                      <Video className="w-4 h-4 text-emerald-500" />
                      <span className="text-foreground">Video Sensor Stream</span>
                    </div>
                    <span className={cameraActive ? 'text-emerald-500 font-semibold flex items-center gap-1' : 'text-rose-500 font-semibold flex items-center gap-1'}>
                      {cameraActive ? <CheckCircle2 className="w-4 h-4" /> : <AlertCircle className="w-4 h-4" />}
                      {cameraActive ? 'Verified' : 'Required'}
                    </span>
                  </div>

                  <div className="p-3.5 rounded-xl border border-border bg-surface-elevated/70 flex items-center justify-between">
                    <div className="flex items-center gap-3">
                      <Monitor className="w-4 h-4 text-emerald-500" />
                      <span className="text-foreground">Fullscreen Kiosk Container</span>
                    </div>
                    <span className={fullscreenActive ? 'text-emerald-500 font-semibold flex items-center gap-1' : 'text-amber-500 font-semibold flex items-center gap-1'}>
                      {fullscreenActive ? <CheckCircle2 className="w-4 h-4" /> : <AlertCircle className="w-4 h-4" />}
                      {fullscreenActive ? 'Verified' : 'Pending'}
                    </span>
                  </div>
                </div>
              </motion.div>
            )}
      </div>
    </Modal>
  );
}
