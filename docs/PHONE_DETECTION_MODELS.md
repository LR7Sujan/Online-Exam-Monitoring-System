# Phone Detection Candidate Models, Licenses & Benchmark (Phase 2)

## 1. Candidate Models & Licenses

| Candidate | Source / Family | License | Commercial-Safe? | Input Size | File Size (Local) | COCO `cell phone` |
|---|---|---|---|---|---|---|
| **EfficientDet-Lite0** *(baseline)* | MediaPipe / TensorFlow | **Apache-2.0** | Yes | `320x320` | ~4.4 MB | Yes |
| **EfficientDet-Lite2** | MediaPipe / TensorFlow | **Apache-2.0** | Yes | `448x448` | `12,138,859` bytes (~11.6 MB `fp16`) | Yes |
| **YOLOX-Nano** | Megvii `YOLOX` | **Apache-2.0** | Yes | `416x416` | `3,659,407` bytes (~3.5 MB `fp32`) | Yes (class `67`) |
| **YOLOX-Tiny** *(recommended)* | Megvii `YOLOX` | **Apache-2.0** | Yes | `416x416` | `20,219,662` bytes (~19.3 MB `fp32`) | Yes (class `67`) |
| *Ultralytics YOLOv8 / YOLO11 / YOLOv10* | *Ultralytics / THU* | ***AGPL-3.0*** | **Excluded** | — | — | — |
| *YOLOv7 / YOLOv9* | *WongKinYiu* | ***GPL-3.0*** | **Excluded** | — | — | — |

## 2. Browser Runtime Options

| Runtime | Package / License | Assets Size | Multi-Threading Headers |
|---|---|---|---|
| **ONNX Runtime Web (`webgpu` -> `wasm` SIMD)** | `onnxruntime-web` (**MIT**) | Local in `client/public/ort/` | **Single-threaded SIMD / WebGPU**: no `COOP`/`COEP` needed. **Multi-threaded WASM**: requires `Cross-Origin-Opener-Policy: same-origin` + `Cross-Origin-Embedder-Policy: require-corp`. |
| **MediaPipe `ObjectDetector`** | `@mediapipe/tasks-vision` `^1.2.3` (**Apache-2.0**) | Local in `client/public/mediapipe/wasm/` | Not required |

## 3. Measured Head-to-Head Benchmark on Phase 1 Clips (Chromium)

All candidates were evaluated in Chromium against the 4 downloaded Phase 1 clips (`2 Hz` seek sampling, `WebGPU` available on this machine):

| Model & Runtime | `Vibrating_alert_iPhone_4` (`>=0.50`) | `Smartphone_EMF_Detection` (`>=0.50`) | `Gigaset` (`>=0.50`) | `neg_speaking_hands` (FA) | Inference `p50` | Inference `p95` |
|---|---:|---:|---:|---:|---:|---:|
| **Baseline `EfficientDet-Lite0` (CPU WASM, `0.60`)** | 99% (`78/79`) | 0% (`0/79`) | 0% (`0/51`) | 0 (`0/79`) | `140–193 ms` | `254–595 ms` |
| **`EfficientDet-Lite2` (`448x448`, CPU WASM)** | **100%** (`39/39`) | 0% (`0/39`) | 0% (`0/25`) | 0 (`0/39`) | `343–378 ms` | `420–720 ms` |
| **`YOLOX-Nano` (`416x416`, WASM SIMD 1-thread)** | **100%** (`39/39`) | 0% (`0/39`) | **12%** (`3/25`, `4/25` @ `0.35`) | 0 (`0/39`) | `103–120 ms` | `141–205 ms` |
| **`YOLOX-Tiny` (`416x416`, WASM SIMD 1-thread)** | **100%** (`39/39`) | **8%** (`3/39`) | 0% (`0/25`) | 0 (`0/39`) | `303–344 ms` | `399–557 ms` |
| **`YOLOX-Tiny` (`416x416`, `WebGPU`)** | **100%** (`39/39`) | **8%** (`3/39`) | 0% (`0/25`) | 0 (`0/39`) | **`48.4–55.0 ms`** | **`55.1–90.4 ms`** |

## 4. Recommendation

- **Recommended Primary Model + Runtime**: **`YOLOX-Tiny` (`416x416`, Apache-2.0, `19.3 MB`) on `onnxruntime-web` (`WebGPU`)**, with automatic fallback to **`YOLOX-Nano` (`416x416`, Apache-2.0, `3.5 MB`) on `WASM SIMD`** when `WebGPU` is unavailable!
  - Meets the **`<= 60 ms`** inference target on this machine (`48.4–55.0 ms` p50 on `WebGPU`), improves recall over both `EfficientDet-Lite0` (`0%` -> `8%` on `Smartphone_EMF_Detection`, `0%` -> `12–16%` with `YOLOX-Nano` on `Gigaset`), keeps **0** false alarms on `neg_speaking_hands.webm`, and uses only permissive licenses (`Apache-2.0` + `MIT`).
  - `EfficientDet-Lite2` (`343–378 ms` p50 CPU) is **not** recommended because it is ~6x slower than the `60 ms` target and still scored `0/39` on `Smartphone_EMF_Detection` and `0/25` on `Gigaset`.

*(Waiting for your approval to wire `YOLOX-Tiny` WebGPU + `YOLOX-Nano` WASM fallback into the production phone-detection worker in Phase 3.)*
