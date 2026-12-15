import { useEffect, useRef, useState } from 'react';
import { detectorWorkerClient } from '../../utils/detectorWorkerClient';

interface DetectionLogEntry {
  id: number;
  time: string;
  score: number;
  width: number;
  height: number;
  inferenceMs: number;
}

export function PhoneLabPage() {
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);

  const [running, setRunning] = useState(false);
  const [threshold, setThreshold] = useState(0.6);
  const [intervalMs, setIntervalMs] = useState(250);
  const [lastInferenceMs, setLastInferenceMs] = useState(0);
  const [lastScore, setLastScore] = useState<number | null>(null);
  const [logs, setLogs] = useState<DetectionLogEntry[]>([]);
  const [error, setError] = useState<string | null>(null);
  const logIdRef = useRef(0);

  const startCamera = async () => {
    setError(null);
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        video: { width: { ideal: 640 }, height: { ideal: 480 }, facingMode: 'user' },
        audio: false,
      });
      streamRef.current = stream;
      if (videoRef.current) {
        videoRef.current.srcObject = stream;
        await videoRef.current.play();
      }
      setRunning(true);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Camera access failed');
    }
  };

  const stopCamera = () => {
    setRunning(false);
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((t) => t.stop());
      streamRef.current = null;
    }
    if (videoRef.current) {
      videoRef.current.srcObject = null;
    }
  };

  useEffect(() => {
    return () => {
      if (streamRef.current) {
        streamRef.current.getTracks().forEach((t) => t.stop());
      }
    };
  }, []);

  useEffect(() => {
    if (!running) return;
    let cancelled = false;
    let inFlight = false;

    const timer = setInterval(async () => {
      if (cancelled || inFlight) return;
      const video = videoRef.current;
      const canvas = canvasRef.current;
      if (!video || video.readyState < 2 || video.videoWidth <= 0) return;

      inFlight = true;
      const t0 = performance.now();
      try {
        const res = await detectorWorkerClient.detectPhone(video, threshold);
        const infMs = Number((performance.now() - t0).toFixed(1));
        if (cancelled) return;

        setLastInferenceMs(infMs);
        setLastScore(res.detected ? (res.score ?? threshold) : null);

        if (canvas) {
          canvas.width = video.videoWidth;
          canvas.height = video.videoHeight;
          const ctx = canvas.getContext('2d');
          if (ctx) {
            ctx.clearRect(0, 0, canvas.width, canvas.height);
            if (res.detected && res.box) {
              ctx.strokeStyle = '#f43f5e';
              ctx.lineWidth = 3;
              ctx.strokeRect(res.box.x, res.box.y, res.box.width, res.box.height);
              ctx.fillStyle = '#f43f5e';
              ctx.font = 'bold 14px monospace';
              ctx.fillText(
                `cell phone ${(100 * (res.score ?? threshold)).toFixed(0)}%`,
                res.box.x,
                Math.max(16, res.box.y - 6)
              );
            }
          }
        }

        if (res.detected && res.box) {
          const entry: DetectionLogEntry = {
            id: ++logIdRef.current,
            time: new Date().toLocaleTimeString(),
            score: Number((res.score ?? threshold).toFixed(3)),
            width: Math.round(res.box.width),
            height: Math.round(res.box.height),
            inferenceMs: infMs,
          };
          setLogs((prev) => [entry, ...prev].slice(0, 100));
        }
      } finally {
        inFlight = false;
      }
    }, intervalMs);

    return () => {
      cancelled = true;
      clearInterval(timer);
    };
  }, [running, threshold, intervalMs]);

  return (
    <div className="min-h-screen bg-background text-foreground p-6 max-w-5xl mx-auto space-y-5 font-mono">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-lg font-bold">Dev Phone Detection Lab (/dev/phone-lab)</h1>
          <p className="text-xs text-muted-foreground">
            Dev-only diagnostic harness (excluded from production builds). Model: EfficientDet-Lite0 (cell phone).
          </p>
        </div>
        <div className="flex items-center gap-2">
          {!running ? (
            <button
              type="button"
              onClick={startCamera}
              className="px-3 py-1.5 rounded-lg bg-brand text-brand-foreground text-xs font-semibold cursor-pointer"
            >
              Start Camera
            </button>
          ) : (
            <button
              type="button"
              onClick={stopCamera}
              className="px-3 py-1.5 rounded-lg bg-rose-500 text-white text-xs font-semibold cursor-pointer"
            >
              Stop Camera
            </button>
          )}
        </div>
      </div>

      {error && <div className="p-3 rounded-xl border border-rose-500/40 bg-rose-500/10 text-xs text-rose-400">{error}</div>}

      <div className="grid grid-cols-1 md:grid-cols-3 gap-3 p-4 rounded-xl border border-border bg-surface text-xs">
        <label className="space-y-1">
          <span>Score threshold: {threshold.toFixed(2)}</span>
          <input
            type="range"
            min={0.2}
            max={0.9}
            step={0.05}
            value={threshold}
            onChange={(e) => setThreshold(Number(e.target.value))}
            className="w-full"
          />
        </label>
        <label className="space-y-1">
          <span>Poll interval: {intervalMs} ms</span>
          <input
            type="range"
            min={100}
            max={500}
            step={50}
            value={intervalMs}
            onChange={(e) => setIntervalMs(Number(e.target.value))}
            className="w-full"
          />
        </label>
        <div className="flex flex-col justify-center">
          <div>Inference: <strong>{lastInferenceMs} ms</strong></div>
          <div>
            Last match:{' '}
            <strong>{lastScore !== null ? `${(lastScore * 100).toFixed(1)}%` : 'None'}</strong>
          </div>
        </div>
      </div>

      <div className="relative aspect-video w-full max-w-2xl rounded-xl border border-border bg-black overflow-hidden">
        <video ref={videoRef} autoPlay playsInline muted className="w-full h-full object-contain" />
        <canvas ref={canvasRef} className="absolute inset-0 w-full h-full pointer-events-none" />
      </div>

      <div className="rounded-xl border border-border bg-surface p-4 space-y-2">
        <div className="flex items-center justify-between text-xs font-bold">
          <span>Detection Log ({logs.length})</span>
          <button
            type="button"
            onClick={() => setLogs([])}
            className="text-muted-foreground hover:text-foreground cursor-pointer"
          >
            Clear
          </button>
        </div>
        <div className="max-h-56 overflow-y-auto text-xs space-y-1">
          {logs.length === 0 ? (
            <div className="text-muted-foreground">No detections logged yet.</div>
          ) : (
            logs.map((l) => (
              <div key={l.id} className="flex items-center justify-between border-b border-border/50 py-1">
                <span>{l.time}</span>
                <span className="text-rose-400 font-semibold">{(l.score * 100).toFixed(1)}%</span>
                <span>{l.width}x{l.height} px</span>
                <span>{l.inferenceMs} ms</span>
              </div>
            ))
          )}
        </div>
      </div>
    </div>
  );
}
