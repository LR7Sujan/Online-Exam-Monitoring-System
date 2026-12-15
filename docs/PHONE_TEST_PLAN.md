# Phone Detection Baseline Test Plan

This test plan defines the local webcam clips needed to measure why the current phone detector (`EfficientDet-Lite0`, class `cell phone`, `320x240` `ImageBitmap` input, `0.60` threshold, `250 ms` interval) misses or delays detections.

## 1. Where to Save Clips (Git-Ignored)

Save all `.mp4` or `.webm` clips under:

```
recordings/phone-detection/
```

(`recordings/` is already in `.gitignore`, so clips will never be committed.)

Also create `recordings/phone-detection/labels.json` giving the exact `startSec` and `endSec` of every phone appearance.

## 2. Required Clips (`15` to `20` seconds each)

### Positive Clips (Phone Present)
1. `phone_20cm.mp4` — Phone held at ~20 cm from camera.
2. `phone_40cm.mp4` — Phone held at ~40 cm from camera.
3. `phone_60cm.mp4` — Phone held at ~60 cm from camera.
4. `phone_arms_length.mp4` — Phone held at arm's length.
5. `phone_near_screen.mp4` — Phone held near the monitor/screen.
6. `phone_near_lens.mp4` — Phone held close to the webcam lens.
7. `phone_below_chin.mp4` — Phone held in the hand below the chin.
8. `phone_to_ear.mp4` — Phone held to the ear.
9. `phone_edge_on.mp4` — Phone held edge-on / tilted sideways.
10. `phone_screen_on.mp4` — Phone with screen lit up.
11. `phone_screen_off.mp4` — Phone with dark/screen-off face.
12. `phone_dark_room.mp4` — Phone in a dimly lit room.
13. `phone_bright_room.mp4` — Phone in a brightly lit room.
14. `phone_partial_frame.mp4` — Phone partly out of frame (corner/bottom edge).
15. `phone_desk_keyboard.mp4` — Phone lying on the desk beside the keyboard.

### Negative Clips (No Phone — False Alarm Measurement)
16. `neg_remote.mp4` — TV/AC remote control in hand/frame.
17. `neg_calculator.mp4` — Scientific/pocket calculator.
18. `neg_wallet.mp4` — Wallet held or on desk.
19. `neg_notebook.mp4` — Small notebook / notepad.
20. `neg_mouse.mp4` — Computer mouse.
21. `neg_cup.mp4` — Mug / cup.
22. `neg_hands_only.mp4` — Hands gesturing / resting chin with no object.
23. `neg_wide_lookdown.mp4` — Wide look-down posture with no phone.

## 3. `recordings/phone-detection/labels.json` Format

```json
{
  "clips": [
    {
      "file": "phone_40cm.mp4",
      "scenario": "distance_40cm",
      "appearances": [
        { "startSec": 3.0, "endSec": 12.0 }
      ]
    },
    {
      "file": "neg_calculator.mp4",
      "scenario": "negative_calculator",
      "appearances": []
    }
  ]
}
```

## 4. Next Step

Once you save the clips and `labels.json` in `recordings/phone-detection/`, I will run the current detector across every clip and write `/docs/PHONE_BASELINE.md` with per-scenario recall, false alarms per hour, score distributions, `p50`/`p95` time-to-detection, minimum pixel size, and ranked root causes.
