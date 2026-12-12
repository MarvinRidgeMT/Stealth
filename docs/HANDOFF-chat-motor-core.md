# Handoff: motor-core from the claude.ai chat session (branch `chat-motor-core`)

The user chose the Claude Code session as lead (Dec 12, ~1:45 AM EST). This branch holds a finished, tested
`packages/motor-core` built in parallel from the same plan. Compare it with your motor-core agent's output and adopt
whatever is better; nothing here has been pushed to `main`.

## What's in it
- `src/analyze.ts`: tap / open-close / pronation analysis (hand-size normalization, gap fill up to 3.5 frames,
  One-Euro filter, **autocorrelation rhythm estimate -> adaptive min peak distance**, prominence peaks with
  sub-frame parabolic timing), all 12 TapFeatures, tremor (Welch PSD, 3-12 Hz, rest band 4-6.5 Hz), quality gate,
  `liveTapCount`, `liveDistance`, `dominantPeriodMs`.
- `src/voice.ts`: pa-ta-ka syllable onsets from the energy envelope.
- `src/synth.ts`: deterministic generator (mulberry32) with ground-truth tap times; options include decrement,
  itiJitter, landmarkNoise, dropout, handScale, pauses (hesitations), choreaAmp (HD), tremorHz/Amp.
- `test/core.test.ts`: 14 tests, all passing; `tsc` clean.

## Stress results (F1 vs ground truth, 60 ms match window)
Inside the quality gate (>= 20 fps, >= 90% coverage), F1 >= 0.95 across 2-6 Hz, noise up to 3% of hand size,
10-15% dropped frames. Known weak spots: landmark noise at 8% of hand size at 2 Hz (F1 ~0.83-0.88, timing
spread on flat peaks); < 20 fps (gate rejects). The rhythm-based min peak distance raised 15 fps + 15% dropout
from F1 ~0.52 to ~0.90.

## Contract differences vs `main`'s types.ts
- SynthOpts here: `durationS`, `decrement` (total fraction lost), `landmarkNoise` (hand sizes), `dropout`,
  `handScale` (relative). `main` uses `durationMs`, `decrementPerTap`, `noise`, `coverage`, `handScalePx`.
- `main` exports `computeQuality` + `TapStream` + `SYNTHETIC_LABEL`; here it's `assessQuality` + `liveTapCount`.
- Ideas worth porting regardless: adaptive min peak distance from autocorrelation; 3.5-frame gap bridging;
  edge-aware ground-truth labels (a peak needs a frame on each side).
