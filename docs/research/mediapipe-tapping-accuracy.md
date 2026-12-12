# MediaPipe Hand Landmarker for fast finger tapping: accuracy, failure modes, fixes

Scheduled research, 2026-12-12 01:30 EST. Topic (a).

## What the evidence says
- **Timing beats amplitude.** Against 120 fps motion capture (healthy adults), RGB MediaPipe single-finger tapping: frequency ICC 0.80 (mean error 0.08 Hz), duration ICC 0.85, but range of motion ICC 0.87 with CCC only 0.49 and ~3.5 cm mean bias. Multi-finger tapping duration ICC 0.44. [Amprimo et al.](https://arxiv.org/pdf/2308.01088)
- **Speed and frame rate are the main risk.** On-device 60-100 fps video: R² 0.98 vs manual annotation, most PD (DBS) features ICC > 0.90. Zoom-style 25 fps compressed stream: R² 0.90, most features ICC 0.0-0.71; error grows with movement speed. Jerk/roughness features are noisy (ICC 0.37). [Acevedo Trebbau et al.](https://arxiv.org/pdf/2308.14679)
- **Degradation study:** 10 fps raises tap-count error most (d = 2.30); dropped frames also hurt (d = 0.65); 240p, brightness and contrast barely matter. [Karger table](https://karger.com/view-large/18096738)
- **Home webcams at 30 fps work for severity rating** (172 PD, ICC 0.76 vs experts), but MediaPipe "can also inaccurately miss the hand in many frames"; blur/noise lowers confidence 0.96 → 0.78. [Islam et al., npj Digit Med 2023](https://pmc.ncbi.nlm.nih.gov/articles/PMC10444879)
- Failure modes: motion blur at fast tapping, thumb-index self-occlusion ("squeezing"), distance dependence, z unreliable.

## Fixes for MotorPrint
1. Request 60 fps (`frameRate: {ideal: 60}`), use `requestVideoFrameCallback` timestamps, reject sessions with frame drops / effective fps < 25.
2. Amplitude as thumb-wrist-index **angle** or distance normalised by hand size (wrist-to-index-MCP); never report cm.
3. Lead with frequency, rhythm and decrement; drop jerk features.
4. Gate on hand-presence ≥ 0.9, interpolate gaps ≤ 5 frames, else mark quality "low".
5. Pre-test coaching: lighting, hand 40-60 cm away, palm facing camera at slight side angle.
