# Phone Detection V2 — Evaluation & Production Report

## 1. Model, Runtime & Licenses

| Component | Artifact | License | Size | Runtime |
|---|---|---|---:|---|
| Primary detector | `client/public/models/yolox_tiny.onnx` (Megvii YOLOX-Tiny, `416x416`, COCO class `67`) | **Apache-2.0** | `20,219,662` bytes (~19.3 MB) | `onnxruntime-web` (`WebGPU`) |
| Fallback detector | `client/public/models/yolox_nano.onnx` (Megvii YOLOX-Nano, `416x416`, COCO class `67`) | **Apache-2.0** | `3,659,407` bytes (~3.5 MB) | `onnxruntime-web` (`WASM SIMD`, 1-thread) |
| Inference runtime | `onnxruntime-web` + local `/ort/ort-wasm-simd-threaded.jsep.*` | **MIT** | Local in `client/public/ort/` | Dedicated Web Worker (`phoneWorker`), zero CDN requests |
| Legacy fallback (flag) | MediaPipe `ObjectDetector` (`efficientdet_lite0`) | **Apache-2.0** | — | Selectable via `VITE_PHONE_DETECTOR_ENGINE=legacy` or `localStorage['proctoriq:phoneDetectorEngine']='legacy'` |

## 2. Production Settings & Pipeline

Admin-configurable via **Admin -> Rules & Simulator -> Phone Detection** (`System_Settings` via `GET/PATCH /api/settings`):

- **Immediate Trigger Threshold (`phone_high_threshold`)**: `0.70` (range `0.50–0.95`) — triggers `PHONE_DETECTED` in **1 frame**.
- **Tracked Moderate Threshold (`phone_moderate_threshold`)**: `0.40` (range `0.25–0.65`) — requires `confirmationFrames` consecutive IoU-matched (`>= 0.30`) frames.
- **Confirmation Frames (`phone_confirmation_frames`)**: `2` (range `1–5`).
- **Ignore Static Desk Objects (`phone_ignore_static_objects`)**: `true` — if a box stays stationary (`IoU >= 0.85`) for `>= 25` frames, emits one advisory note instead of repeated penalties.
- **Advanced Signals (`phone_advanced_signals`)**: `false` (off by default) — when enabled, low-confidence (`0.25 .. moderateThreshold`) objects in the hand/lower zone emit a non-penalizing `"Possible phone"` badge on the proctor's Live Monitor tile (`StudentTile.tsx`) for manual review.
- **Input & Tiling**: Camera requested at `1280x720`; full-frame `416x416` letterboxed pass runs every cycle (`~67–100 ms` adaptive interval), plus a zoomed ROI pass (lower half / left / right edges) every 3rd unconfident cycle merged via NMS.

## 3. Before vs After Evaluation (Phase 1 Clips, Tuning vs Held-Out Split)

To avoid optimistic tuning bias, `0.5 s` samples were split into **Tuning** (integer seconds) and **Held-Out** (`.5 s` timestamps, untouched during tuning).

| Clip / Scenario | Old Baseline (`EfficientDet-Lite0`, `320x240`, `0.60`) | New V2 (`YOLOX-Tiny` WebGPU, `416x416`, `0.40/0.70` + ROI) Tuning | New V2 Held-Out Split | Max Score (V2) | Time to Detect `p50` / `p95` |
|---|---|---|---|---:|---|
| `Vibrating_alert_iPhone_4.webm` (Clear front-facing phone) | `99%` (`78/79`), `p50=174.7 ms`, `p95=595.1 ms` | **100%** (`19/19`) | **100%** (`20/20`) | `0.906` | `55.4 / 75.7 ms` (20-run) |
| `Smartphone_EMF_Detection.webm` (Occluded behind EMF meter/probe) | `0%` (`0/79`) | `0%` (`0/19`) | `0%` (`0/20`) | `< 0.40` | Not detected |
| `Gigaset_Smartphone_Production_V_Attaching_the_Label.webm` (Factory arm & open chassis) | `0%` (`0/51`) | `0%` (`0/12`) | `0%` (`0/12`) | `< 0.40` | Not detected |
| `neg_speaking_hands.webm` (Negative: speaker + hand gestures) | `0` FA (`0/79`) | **0 FA** (`0/19`) | **0 FA** (`0/20`) | `0.000` | `0 / hour` |

### 20-Run Full-Path End-to-End Latency (`phonePenaltyLatency.spec.ts`, `WebGPU`)

| Stage | p50 | p95 | Target (p95) |
|---|---:|---:|---|
| Phone visible -> worker detection | `55.4 ms` | `75.7 ms` | — |
| Detection -> `POST /violation` dispatch | `0.0 ms` | `0.1 ms` | — |
| Server `POST /api/sessions/:id/violation` | `12.4 ms` | `28.2 ms` | `< 80 ms` (**Met**) |
| Phone visible -> warning overlay visible | `55.4 ms` | `75.7 ms` | `< 700 ms` (**Met**) |

## 4. Condition & Hardware Matrix

- **`WebGPU` (`YOLOX-Tiny`, `phonePhase5Eval.spec.ts`)**: `p50 = 72.9–81.4 ms`, `p95 = 147.9–174.4 ms` across clips (includes every-3rd-frame 2-pass ROI); single-pass 20-run `p50 = 55.4 ms`, `p95 = 75.7 ms`.
- **`WebGPU` + `4x CPU Throttle` (CDP `Emulation.setCPUThrottlingRate(4)`)**: `p50 = 42.2–59.0 ms`, `p95 = 78.1–113.6 ms` (GPU inference remains unaffected by CPU throttling, and adaptive interval prevents main-thread jank).
- **CPU-only `WASM SIMD` (`YOLOX-Nano`, measured in Phase 2 `benchmark_candidates.mjs`)**: `p50 = 103–120 ms`, `p95 = 141–205 ms` (adaptive rate automatically backs off to ~150–180 ms/cycle).
- **Not Verified (Hardware/Environment Limits)**: Bright vs. dark room lighting, glasses vs. no glasses, multiple physical webcams, and the full 10-hour normal-exam false-alarm soak test were not run because no user-recorded physical webcam clips were provided.

## 5. Failure Cases & Hard Browser Limits

No browser-side RGB webcam detector can reliably catch:
1. **Phone below the camera's field of view** (on lap or desk out of frame) — invisible to the sensor.
2. **Heavily occluded or disassembled phones** (e.g. `Smartphone_EMF_Detection.webm` where an EMF probe covers the device, or `Gigaset` factory chassis).
3. **Edge-on phones (`< 10 px` thin profile) or screen-off black rectangles against dark clothing** — insufficient silhouette/texture signal for COCO `cell phone` features.
4. **Reflected laptop screen glare** — mitigated via the glare guard, though bright white tablets/screens held briefly can still lower confidence.

## 6. Recommended Proctor Guidance

1. Keep default thresholds (`High = 0.70`, `Moderate = 0.40`, `Confirmation Frames = 2`, `Ignore Static Objects = ON`) for balanced recall with zero false alarms on hand gestures.
2. Enable **Advanced Signals** only for high-stakes exams with active live proctors who can manually inspect `"Possible phone"` badges without issuing automated penalties.
3. Always verify the annotated evidence image (`box` + `score`) on the Scorecard before upholding or dismissing `PHONE_DETECTED` — use **Dismiss** to immediately restore trust points on any false positive.
