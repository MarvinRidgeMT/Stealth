# @motorprint/core algorithm (reference for the Python mirror)

Source of truth: `src/*.ts`. Fixtures: `fixtures/*.json` = `{ name, note, synth, recording, expected }`
where `expected = analyze(recording)`. A mirror should match `expected` to ~1e-6 relative (same float64 ops).
All times are ms. "Scale units" = distances divided by the hand scale.

## 0. Frame preparation
1. Drop frames whose `t` is not finite; stable-sort the rest by `t` ascending.
2. A frame "has a hand" iff `hand` exists and `hand.landmarks.length >= 21`.
3. Distances are 2-D Euclidean on normalized image `(x, y)`; `z` is ignored. No aspect correction.

## 1. Hand scale
`scale = median( dist(lm[0], lm[9]) )` over frames with a hand (median = percentile 0.5 below). 0 if none.

## 2. Percentile (used everywhere)
Sort ascending; `pos = p*(n-1)`; `lo=floor(pos)`, `hi=ceil(pos)`; `s[lo] + (s[hi]-s[lo])*(pos-lo)` (numpy "linear").
Empty input -> 0. Mean = arithmetic; std = population (divide by n); CV = std/mean, 0 if n<2 or mean==0.

## 3. Tap signal, gap interpolation, segments
Raw value per hand frame: `d = dist(lm[4], lm[8]) / scale` (if `scale <= 0` there are no segments).
Walk frames in order. Missing frames (no hand or non-finite `d`) after a valid sample are held as pending.
At the next valid sample at `t_b` with previous valid `(t_a, v_a)`:
- if `t_b - t_a <= 100` (MAX_GAP_MS): insert each pending frame time `tp` with `v_a + (v_b - v_a)*(tp - t_a)/(t_b - t_a)`;
- else close the current segment and start a new one at `t_b`.
Leading/trailing missing frames are dropped.

## 4. One-Euro filter (reset at the start of every segment)
Params: `minCutoff = 5.0 Hz`, `beta = 2.0`, `dCutoff = 1.0 Hz`. `alpha(fc, dt) = 1 / (1 + (1/(2*pi*fc)) / dt)`, `dt` in seconds.
- First sample: output = x; store `xPrev = x`, `dxPrev = 0`, `tPrev = t`.
- Else `dt = (t - tPrev)/1000`; if `dt <= 0` output `xPrev` and change nothing.
- `dx = (x - xPrev)/dt`; `dxHat = a_d*dx + (1-a_d)*dxPrev` with `a_d = alpha(dCutoff, dt)`;
  `fc = minCutoff + beta*|dxHat|`; `xHat = a*x + (1-a)*xPrev` with `a = alpha(fc, dt)`; store `xPrev=xHat, dxPrev=dxHat, tPrev=t`.

## 5. Peak detection (hysteresis; identical code online and offline)
Threshold: `thr = max(0.25*(p95 - p5), 0.05)` over ALL filtered samples of ALL segments (offline).
State: `trough` (t, v, idx), `cand` (t, v, idx), `lastPeakT = -inf`. At each segment start: `trough = cand = null` (lastPeakT kept).
For each filtered sample `(t, v, idx)` (idx = index within segment):
1. if `trough is null` or `v < trough.v`: `trough = sample`, `cand = null`; next sample.
2. elif `cand is null` or `v > cand.v`: `cand = sample`; next sample.
3. elif `cand.v - v >= thr` and `cand.v - trough.v >= thr`: confirm: `trough = sample`, `cand = null`;
   if `cand.t - lastPeakT < 80` (MIN_SEPARATION_MS) discard it; else emit peak `{t: cand.t, v: cand.v, idx, troughV, troughIdx}` (trough before reset) and set `lastPeakT = cand.t`.
Tap amplitude = `peak.v - peak.troughV` (scale units). Event = `{ t: peak.t, amplitude }`.

## 6. Tap features (TapFeatures)
- Velocity per segment: central difference `(f[i+1]-f[i-1])/((t[i+1]-t[i-1])/1000)`, one-sided at ends (indices clamped), 0 if dt=0; n<2 -> all 0.
- For peak k in a segment: `open_k = max(0, max vel[troughIdx..idx])`; `close_k = max(0, max -vel[idx..end])` where `end` = next peak's troughIdx in the same segment, else last index.
- ITIs: differences of consecutive peak times **within the same segment** only.
- `tapCount` = number of peaks; `meanAmplitude` = mean(amps); `amplitudeCV` = CV(amps);
  `openSpeed`/`closeSpeed` = median(open_k)/median(close_k) (scale units / s).
- If ITIs exist: `itiMeanMs` = mean, `itiCV` = CV, `rateHz = 1000/itiMeanMs`, `hesitations` = count(ITI > 2*median(ITI)).
  Else if tapCount>0: `rateHz = tapCount / (durationMs/1000)` with `durationMs = t_last - t_first` of sorted frames (fallback `rec.durationMs` if <2 frames).
- If n >= 3: `third = floor(n/3)`, `first = mean(amps[0:third])`, `last = mean(amps[n-third:])`,
  `decrementSlopePct = 100 * slope(k -> amps[k], k=0..n-1) / first` (least squares), `decrementRatio = last/first` (both 0/1 if first==0).
  Else `decrementSlopePct = 0`, `decrementRatio = 1`.
- `extraneousMotion = hypot(std(wrist x), std(wrist y)) / scale` over raw hand frames (not interpolated), 0 if <2.
- Defaults for empty input: all 0 except `decrementRatio = 1`.

## 7. Quality
`fps = (nFrames-1)*1000/(t_last - t_first)` (0 if <2 frames or span 0); `coverage = handFrames/nFrames`;
`handScalePx = scale*640`. Rounded with JS `Math.round` (half up): fps 2 dp, coverage 4 dp, handScalePx 1 dp (rules use unrounded values).
Reasons (plain language) for: no frames; `fps < 20`; `coverage < 0.9`; `handScalePx < 40` or `> 400` (only if any hand);
tap task only: `tapCount < 3`. `ok = reasons is empty`. (Exact reason strings: see `src/quality.ts`.)

## 8. Series
Concatenate all segments' `t` and filtered `f`. If n > 600 pick indices `round(i*(n-1)/599)`, i=0..599 (JS round = half up).

## 9. Non-tap tasks (Tier-1 placeholder; TremorFeatures)
Index tip (8) `x/scale`, `y/scale` from hand frames, resampled on the grid `t0, t0+1000/fps, ... <= t_last` (fps = measured fps)
by linear interpolation between neighbouring hand frames. Need >= 16 samples, else zeros.
Welch per axis: segLen `L = min(n, round(4*fs))`, step `floor(L/2)`, Hann `w[i] = 0.5-0.5cos(2*pi*i/(L-1))`,
per-segment least-squares linear detrend, direct DFT, `P[k] = |X_k|^2/(fs*sum w^2)`, doubled except k=0 and (even L) Nyquist, averaged over segments.
`P = Px + Py`; band 3..min(12, fs/2) Hz inclusive; `peakHz` = argmax bin (first max); `bandPower = sum P*df`;
`restBandShare = (sum over 4..6 Hz) / bandPower`. Series = linearly detrended resampled x. `events = []`.

## 10. Live TapStream (browser)
Same filter + detector, per frame: skip frames without a hand (distance null); gap > 100 ms since last valid -> reset filter and detector segment;
non-increasing t ignored. Scale = median of last 300 wrist-MCP distances; threshold from p5/p95 of last 300 filtered values.
Agrees with analyze() within +/-1 tap at coverage >= 0.9 (tested); not mirrored in Python.

## 11. Synthetic recordings (synthRecording, mulberry32 seed)
Raised-cosine tap cycles: ITI_k = (1000/rateHz)(1 + itiJitter*(2u-1)); aperture = 0.05 + A_k*0.5*(1-cos(2*pi*phase)),
A_k = amplitude*max(0.1, 1 - decrementPerTap*k); label.taps = cycle mid-points (peak opening) with peak <= durationMs - ITI/4.
Missing frames: half in contiguous 0.4 s gaps, half random. Gaussian landmark noise; coords rounded to 5 dp.
Note: jitter is applied per cycle, so measured peak-to-peak itiCV ~ itiJitter/sqrt(6).
