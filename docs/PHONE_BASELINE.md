# Phone Detection Baseline Report (Phase 1)

## 1. Current Pipeline Summary

- **Model & Version**: MediaPipe `@mediapipe/tasks-vision` (`^1.2.3`) `ObjectDetector` with `efficientdet_lite0/float32/1/efficientdet_lite0.tflite` (loaded from `https://storage.googleapis.com/mediapipe-models/...` at runtime).
- **Class**: `categoryAllowlist: ['cell phone']` (also matches `'phone'`).
- **Input Resolution**: Main thread calls `createImageBitmap(video, { resizeWidth: 320, resizeHeight: 240, resizeQuality: 'low' })` before transferring to `detector.worker.ts`.
- **Cadence & Threshold**: `usePhoneDetection.ts` polls every `250 ms` (`4 Hz`), pausing when `document.hidden` or `isPaused` is true. Worker initializes `ObjectDetector` with `scoreThreshold: 0.35` and filters against `threshold = 0.60` (configurable via `System_Settings.phone_confidence_threshold`).
- **Confirmation**: `InstantPhoneTracker` (single-frame trigger with `3 s` post-dismiss cooldown; `PhoneDetectionWindow(5, 3)` exists as legacy).
- **Main Thread vs Worker**: `createImageBitmap` runs on the main thread; `ObjectDetector.detect(bitmap)` runs in `detector.worker.ts`, with a `600 ms` timeout fallback to `detectPhoneInVideo` on the main thread.

## 2. Measured Baseline Results (4 Public CC Clips in Chromium)

Clips downloaded into git-ignored `recordings/phone-detection/` and sampled at `4 Hz` (`250 ms` step):

| Clip | Scenario | Resolution | Frames | Recall (`320x240`, `0.60`) | Recall (`320x240`, `0.35`) | Recall (`640x480`, `0.35`) | Max Score (`320`) | Min Box Dim (`320`) | Worker Inf `p50` / `p95` |
|---|---|---|---:|---:|---:|---:|---:|---:|---:|
| `Vibrating_alert_iPhone_4.webm` | Large front-facing phone | `1280x720` | 79 | **99%** (`78/79`) | **100%** (`79/79`) | **100%** (`79/79`) | `0.706` | `87 px` | `174.7 / 595.1 ms` |
| `Smartphone_EMF_Detection.webm` | Hand-held / angled phone | `1920x1080` | 79 | **0%** (`0/79`) | **8%** (`6/79`) | **23%** (`18/79`) | `0.429` | `38 px` | `193.4 / 254.4 ms` |
| `Gigaset_Smartphone_Production_V_Attaching_the_Label.webm` | Handled / occluded phone | `1280x720` | 51 | **0%** (`0/51`) | **2%** (`1/51`) | **0%** (`0/51`) | `0.396` | `17 px` | `163.1 / 290.7 ms` |
| `neg_speaking_hands.webm` | Negative (speaker + hands) | `1080x606` | 79 | **0%** (`0/79` FA) | **0%** (`0/79` FA) | **0%** (`0/79` FA) | `0.000` | — | `140.2 / 254.3 ms` |

- **Negative False Alarm Rate**: `0` false alarms in `20 s` (`0 / hour`) at both `0.60` and `0.35` on `neg_speaking_hands.webm`.
- **Minimum Effective Object Size (`320x240`)**: `~38 px` at `0.35` threshold; `~87 px` at `0.60` threshold.
- **Time from First Visible Frame to Detection**: `0.25 s` (`p50`) on large front-facing phones (`Vibrating_alert_iPhone_4.webm`); `> 12–20 s` (never detected at `0.60`) on hand-held/angled/smaller phones.

## 3. Ranked Root Causes (With Evidence)

1. **Score threshold (`0.60`) is too high for `EfficientDet-Lite0` on non-ideal phones**:
   - *Evidence*: On `Smartphone_EMF_Detection.webm` and `Gigaset`, phones scored `0.396–0.429`, yielding `0%` recall at `0.60` vs `8%` at `0.35`.
2. **Model capacity (`EfficientDet-Lite0`) is too small for angled, hand-held, or partially occluded phones**:
   - *Evidence*: Even at `640x480` and `0.35`, `Smartphone_EMF_Detection.webm` only reached `23%` recall and `Gigaset` reached `0%`.
3. **Aggressive `320x240` (`resizeQuality: 'low'`) input downscaling**:
   - *Evidence*: Increasing input from `320x240` (`low`) to `640x480` (`medium`) tripled recall on `Smartphone_EMF_Detection.webm` (`8%` -> `23%` at `0.35`).
4. **Slow worker inference (`p50 = 140–193 ms`, `p95 = 254–595 ms`) + `600 ms` main-thread fallback**:
   - *Evidence*: `p95` reached `595.1 ms` on `Vibrating_alert_iPhone_4.webm`, right against the `600 ms` timeout in `detectorWorkerClient.ts` that triggers main-thread `detectPhoneInVideo` fallback.
5. **Runtime CDN dependency (`storage.googleapis.com` & `cdn.jsdelivr.net`)**:
   - *Evidence*: Cold model download causes initial latency spike and fails offline or in restricted networks.

## 4. What Could Not Be Verified

- Self-recorded webcam scenarios from `PHONE_TEST_PLAN.md` (specific distances `20/40/60 cm`, near-lens/near-screen, dark vs bright room, screen-on vs screen-off, and specific negative lookalikes like remote/calculator/wallet/notebook/mouse/cup) were not recorded by the user and remain unmeasured on real webcam hardware.
