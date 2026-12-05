import React from 'react';
import { motion } from 'framer-motion';
import { CameraOff, MicOff, ShieldAlert, RefreshCw, Lock } from 'lucide-react';

export type CameraIssueReason =
  | 'permission_denied'
  | 'device_busy'
  | 'not_found'
  | 'sensor_dropped'
  | 'model_failed';

interface CameraDeniedBlockerProps {
  deviceType?: 'camera' | 'microphone' | 'both';
  reason?: CameraIssueReason;
  onRetry: () => void;
  onReportToProctor?: () => void;
}

export const CameraDeniedBlocker: React.FC<CameraDeniedBlockerProps> = ({
  deviceType = 'camera',
  reason = 'permission_denied',
  onRetry,
  onReportToProctor,
}) => {
  const isMic = deviceType === 'microphone';
  const isBoth = deviceType === 'both';

  let title = isBoth
    ? 'Camera & Microphone Access Denied'
    : isMic
    ? 'Microphone Access Denied'
    : 'Camera Access Denied';

  let description = isBoth
    ? 'ProctorIQ requires continuous webcam video and microphone telemetry to verify candidate presence and room environment throughout your assessment. Audio is analyzed on-device only and is never stored.'
    : isMic
    ? 'ProctorIQ requires continuous microphone audio telemetry to analyze on-device for talking or speech. Audio is never recorded or uploaded to our servers.'
    : 'ProctorIQ requires continuous optical webcam verification to detect face presence and maintain the integrity of your examination.';

  let stepsTitle = 'How to unblock permissions:';
  let steps = [
    'Click the lock or media icon in your browser address bar.',
    'Change Camera & Microphone permission to "Allow".',
    'Click the button below to resume hardware monitoring.',
  ];

  if (reason === 'device_busy') {
    title = isMic ? 'Microphone In Use by Another App' : 'Camera In Use by Another App';
    description =
      'Another application or browser tab is currently holding your camera or microphone. Close the other application so ProctorIQ can access your sensor.';
    stepsTitle = 'How to free your device:';
    steps = [
      'Close other video/meeting apps (Zoom, Teams, Meet, OBS, or extra browser tabs).',
      'Ensure no other window is recording from the camera.',
      'Click "Retry Hardware Verification" below.',
    ];
  } else if (reason === 'not_found') {
    title = isMic ? 'No Microphone Detected' : 'No Camera Detected';
    description =
      'ProctorIQ could not find a working camera or microphone on this device. Connect a webcam and microphone to continue.';
    stepsTitle = 'How to resolve:';
    steps = [
      'Connect or enable your webcam and microphone in system settings.',
      'Check that privacy shutters or hardware mute switches are off.',
      'Click "Retry Hardware Verification" below.',
    ];
  } else if (reason === 'sensor_dropped') {
    title = isMic ? 'Microphone Disconnected Mid-Exam' : 'Camera Disconnected Mid-Exam';
    description =
      'Your sensor feed stopped unexpectedly during the examination. Your proctor has been notified and no automatic penalty was applied.';
    stepsTitle = 'How to reconnect:';
    steps = [
      'Check your USB cable, browser tab permissions, or privacy switch.',
      'Ensure no other app took control of the camera or microphone.',
      'Click "Retry Hardware Verification" below to resume your exam.',
    ];
  } else if (reason === 'model_failed') {
    title = 'Detection Model Failed to Load';
    description =
      'The on-device proctoring vision model could not be initialized. Retry loading the model or notify your proctor for assistance.';
    stepsTitle = 'Troubleshooting steps:';
    steps = [
      'Verify your internet connection or firewall allows model assets.',
      'Click "Retry Hardware Verification" below to reload the detector.',
      'If it persists, click "Report to Proctor" to log a technical issue.',
    ];
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-background/90 backdrop-blur-xl">
      <motion.div
        initial={{ opacity: 0, scale: 0.92, y: 15 }}
        animate={{ opacity: 1, scale: 1, y: 0 }}
        transition={{ duration: 0.35, ease: 'easeOut' }}
        className="relative max-w-lg w-full rounded-3xl border border-rose-500/40 bg-surface/95 p-7 shadow-layered-md backdrop-blur-2xl text-center space-y-5 overflow-hidden"
      >
        {/* Top highlight bar */}
        <div className="absolute top-0 left-0 right-0 h-1 bg-gradient-to-r from-rose-500 to-amber-500" />

        {/* Pulsing Icon */}
        <div className="relative mx-auto w-16 h-16 rounded-2xl bg-rose-500/10 border border-rose-500/40 flex items-center justify-center">
          {isMic ? (
            <MicOff className="w-8 h-8 text-rose-500 animate-pulse" />
          ) : (
            <CameraOff className="w-8 h-8 text-rose-500 animate-pulse" />
          )}
          <span className="absolute -top-1 -right-1 flex h-4 w-4">
            <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-rose-500/75 opacity-75"></span>
            <span className="relative inline-flex rounded-full h-4 w-4 bg-rose-500"></span>
          </span>
        </div>

        {/* Heading */}
        <div className="space-y-1">
          <h2 className="text-xl font-bold tracking-tight text-foreground flex items-center justify-center gap-2">
            <ShieldAlert className="w-5 h-5 text-rose-500" />
            <span>{title}</span>
          </h2>
          <p className="text-xs font-mono text-muted-foreground">
            PROCTORING INTEGRITY LOCKOUT // HARDWARE TELEMETRY REQUIRED
          </p>
        </div>

        {/* Message */}
        <p className="text-sm text-muted-foreground leading-relaxed">{description}</p>

        {/* Instructions */}
        <div className="rounded-2xl border border-border bg-surface-elevated/70 p-4 text-left space-y-2 text-xs text-foreground">
          <div className="font-semibold text-brand flex items-center gap-1.5">
            <Lock className="w-3.5 h-3.5" />
            <span>{stepsTitle}</span>
          </div>
          <ol className="list-decimal list-inside space-y-1 font-sans text-muted-foreground pl-1">
            {steps.map((s) => (
              <li key={s}>{s}</li>
            ))}
          </ol>
        </div>

        {/* Actions */}
        <div className="pt-2 flex flex-wrap items-center justify-center gap-2.5">
          <button
            type="button"
            data-testid="camera-retry-button"
            onClick={onRetry}
            className="py-2.5 px-5 rounded-xl font-semibold text-xs text-accent-foreground bg-gradient-to-r from-accent-from via-accent-via to-accent-to hover:opacity-95 shadow-md shadow-accent/20 active:scale-[0.99] transition-all flex items-center gap-2 cursor-pointer"
          >
            <RefreshCw className="w-4 h-4" />
            <span>Retry Hardware Verification</span>
          </button>
          {onReportToProctor && (
            <button
              type="button"
              data-testid="report-to-proctor-button"
              onClick={onReportToProctor}
              className="py-2.5 px-4 rounded-xl font-semibold text-xs text-foreground border border-border bg-surface-elevated hover:bg-muted transition-all cursor-pointer"
            >
              Report to Proctor
            </button>
          )}
        </div>
      </motion.div>
    </div>
  );
};
