# Strict Proctoring Real-Webcam Test Plan

This test plan defines the real-webcam clips needed to benchmark and tune the **Head Pose** (`HEAD_TURN_LEFT`, `HEAD_TURN_RIGHT`, `HEAD_LOOK_UP`, `HEAD_LOOK_DOWN`) and **Lip Movement** (`LIP_MOVEMENT`) presets (`STANDARD`, `STRICT`, `VERY_STRICT`).

## 1. Where to Save Clips (Git-Ignored)

Save all recorded `.mp4` or `.webm` clips under:

```
recordings/strict-proctoring/
```

(`recordings/` is already listed in `.gitignore`, so your video clips will never be committed.)

Also create `recordings/strict-proctoring/labels.json` describing the ground-truth intervals for each clip (template below).

## 2. Recording Setup

- **Clip length**: `20` to `30` seconds per clip.
- **Calibration lead-in**: For the first `4` seconds of every clip, look straight at the screen and stay still so the calibration baseline can be computed from the clip itself.
- **Diversity (ideal)**:
  - `2` to `3` different people
  - With glasses and without glasses
  - Bright room and dim room
  - Laptop webcam and (if available) external webcam

## 3. Required Scenarios

### A. Normal / Honest Behavior (Must produce NO warnings or minimal false alarms)
Record `20–30s` clips of normal exam-taking behavior:
1. `normal_reading_typing.mp4` — Reading on-screen text, scrolling, typing answers, blinking, breathing, natural micro-movements.
2. `normal_chin_rest.mp4` — Resting chin on a hand while reading.
3. `normal_smile_swallow.mp4` — Natural smiling, swallowing, clearing throat.
4. `normal_yawn_cough.mp4` — A yawn and a cough (explicitly logged for review; note how many warnings this costs).
5. `normal_dim_glasses.mp4` — Normal reading/typing in a dim room wearing glasses.

### B. Head Pose Violations (Must warn)
Record `20–30s` clips (after `4s` neutral lead-in), testing **slight (~10°)**, **normal (~20°)**, and **large (~40°)** angles at slow and fast speeds:
6. `head_left_angles.mp4` — Turn head left (~10°, ~20°, ~40°), returning to center between turns.
7. `head_right_angles.mp4` — Turn head right (~10°, ~20°, ~40°), returning to center between turns.
8. `head_up_angles.mp4` — Look up (~10°, ~20°, ~40°).
9. `head_down_angles.mp4` — Look down (~10°, ~20°, ~40°).
10. `head_fast_turn_loss.mp4` — Fast head turn (~40°+) where face briefly leaves tracking.

### C. Keyboard vs Desk/Lap Look-Down
11. `lookdown_keyboard_brief.mp4` — Brief glances down to the keyboard while typing (`< 1s` vs sustained).
12. `lookdown_desk_lap.mp4` — Sustained look down at a desk or lap (`2–4s`).

### D. Lip Movement & Audio Scenarios
13. `lip_silent_reading.mp4` — Silent reading while visibly moving lips.
14. `lip_whispering.mp4` — Quiet whispering (both open-mouth and near-closed mouth).
15. `lip_speaking.mp4` — Normal speaking (with and without audio track).
16. `lip_humming.mp4` — Humming with lips closed / slightly parted.
17. `lip_hand_over_mouth.mp4` — Talking with a hand partially covering the mouth.

## 4. Labels File (`recordings/strict-proctoring/labels.json`)

Use the following format so the offline benchmark can compute exact detection rate, false alarms per minute, `p50`/`p95` time-to-warning, and split clips 50/50 (tuning vs untouched validation):

```json
{
  "clips": [
    {
      "file": "normal_reading_typing.mp4",
      "split": "tune",
      "lighting": "bright",
      "glasses": false,
      "camera": "laptop",
      "events": []
    },
    {
      "file": "head_left_angles.mp4",
      "split": "validate",
      "lighting": "bright",
      "glasses": true,
      "camera": "laptop",
      "events": [
        { "code": "HEAD_TURN_LEFT", "angle": "10deg", "startSec": 6.0, "endSec": 8.0 },
        { "code": "HEAD_TURN_LEFT", "angle": "20deg", "startSec": 12.0, "endSec": 14.5 },
        { "code": "HEAD_TURN_LEFT", "angle": "40deg", "startSec": 19.0, "endSec": 21.5 }
      ]
    }
  ]
}
```

## 5. Next Step

Once you have saved the clips and `labels.json` under `recordings/strict-proctoring/`, let me know and I will:
1. Run the detector across all clips (offline + dev overlay).
2. Tune presets on the `tune` split and measure untouched final numbers on the `validate` split.
3. Report per-scenario detection rate, false alarms/minute, `p50`/`p95` latency, angle/aperture ranges, honest-behavior false alarms, and cases a camera cannot judge (such as closed-mouth whispering).
