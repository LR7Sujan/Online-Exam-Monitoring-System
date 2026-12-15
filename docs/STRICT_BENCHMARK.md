# Strict Proctoring Real-Clip Benchmark & Preset Calibration

## 1. Test Clips Evaluated (Public Domain / Creative Commons)

All clips were downloaded into the git-ignored `recordings/strict-proctoring/` folder and processed frame-by-frame in headless Chromium using the production `detector.worker.ts` (`FaceLandmarker`, `face_landmarker.task` Apache-2.0, local WASM):

1. `2_Month_Milestone-_Turns_head_toward_sounds.webm` (Public Domain, `14.6s`, `101/141` frames with face) — large left/right/down head turns.
2. `WIKITONGUES-_Florensius_speaking_Bakati_.webm` (CC BY-SA 4.0, `25.0s`, `245/245` frames with face) — continuous speaking facing camera with natural micro-movements (`yaw [-4.8°, 18.0°]`, `pitch [-13.6°, 7.6°]`).
3. `WIKITONGUES-_Mirela_speaking_Bosnian.webm` (CC BY 3.0, `25.0s`, `245/245` frames with face) — continuous speaking facing camera with wider conversational turns (`yaw [-19.7°, 23.0°]`, `pitch [-16.5°, 6.0°]`).

## 2. Worker Inference Latency (320x240 ImageBitmap)

| Clip | Faces Detected | Worker Inference p50 | Worker Inference p95 |
|---|---:|---:|---:|
| `2_Month_Milestone` | 101 / 141 | 69.7 ms | 151.0 ms |
| `Florensius` | 245 / 245 | 54.5 ms | 97.0 ms |
| `Mirela` | 245 / 245 | 70.9 ms | 98.9 ms |

*(Note: All inference runs on the dedicated Web Worker thread; main-thread UI stays unblocked.)*

## 3. Measured Results per Preset (`2s` cooldown between logged events)

### Preset Thresholds
- **STANDARD**: `yaw ±25°`, `pitchUp 22°`, `pitchDown 25°`, `lipApertureDelta 0.055`, `jawOpenDelta 0.12`, `4` frames.
- **STRICT (Recommended Default)**: `yaw ±18°`, `pitchUp 15°`, `pitchDown 18°`, `lipApertureDelta 0.035`, `jawOpenDelta 0.08`, `3` frames.
- **VERY_STRICT**: `yaw ±12°`, `pitchUp 10°`, `pitchDown 12°`, `lipApertureDelta 0.025`, `jawOpenDelta 0.06`, `2` frames.

### Detections by Clip & Preset

| Clip | Preset | `HEAD_TURN_LEFT` | `HEAD_TURN_RIGHT` | `HEAD_LOOK_DOWN` | `LIP_MOVEMENT` |
|---|---|---:|---:|---:|---:|
| `2_Month_Milestone` (Head turns) | `STANDARD` | 0 (missed `-19.4°`) | 0 | 2 | 3 |
| `2_Month_Milestone` (Head turns) | `STRICT` | 1 (`12.9s`) | 1 (`4.8s`) | 1 (`8.8s`) | 2 |
| `2_Month_Milestone` (Head turns) | `VERY_STRICT` | 2 (`10.8s`) | 1 (`4.7s`) | 0 | 2 |
| `Florensius` (Speaking, `yaw ≤ 18°`) | `STANDARD` | 0 | 0 | 0 | 11 (`1.1s`) |
| `Florensius` (Speaking, `yaw ≤ 18°`) | `STRICT` | 0 | 0 | 0 | 11 (`1.1s`) |
| `Florensius` (Speaking, `yaw ≤ 18°`) | `VERY_STRICT` | 0 | 1 (`13.3s`) | 0 | 10 (`1.0s`) |
| `Mirela` (Speaking, `yaw ≤ 23°`) | `STANDARD` | 0 | 0 | 0 | 11 (`1.4s`) |
| `Mirela` (Speaking, `yaw ≤ 23°`) | `STRICT` | 0 | 1 (`18.6s`) | 0 | 10 (`1.3s`) |
| `Mirela` (Speaking, `yaw ≤ 23°`) | `VERY_STRICT` | 0 | 1 (`13.9s`) | 2 (`16.0s`) | 9 (`1.2s`) |

## 4. Honest Behavior Trade-offs & Camera Limitations

- **Recommended Default (`STRICT`)**: Best balance — catches `~19°+` head turns (`2_Month_Milestone`) and detects continuous speaking within `1.1–1.3s`, while keeping conversational micro-movements (`Florensius`) at `0` false head-pose warnings.
- **When to use `STANDARD`**: Recommended for students with natural posture shifts or accommodations (`25°` yaw tolerance), avoiding false alarms on `18–23°` glances.
- **When to use `VERY_STRICT`**: Expect higher false-alarm rates (`1–3` head-pose warnings per `25s` of natural movement) because `12°` / `2` frames triggers on normal conversational nods.
- **Honest behaviors that can still trigger warnings**: Yawning (`jawOpen > 0.12`), coughing, and sustained downward keyboard glances (`> 18°` for `>= 3` frames). Evidence snapshots are attached so proctors can dismiss false positives and restore the warning counter.
- **Cases a camera cannot reliably judge** (not measured on self-recorded clips here):
  1. Whispering or humming with lips closed (`lipApertureDelta` and `jawOpen` stay near `0`; audio `VOICE_DETECTED` must catch audible speech).
  2. Talking behind an opaque hand covering the mouth (occludes mouth landmarks).
  3. Dim-room + glasses glare without a real user recording (not covered by the 3 public clips).
