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
cycle tasks (tap, openclose, pronation): `cycles < 3` (task-specific wording). `ok = reasons is empty`. (Exact reason strings: see `src/quality.ts`.)

## 8. Series
Concatenate all segments' `t` and filtered `f`. If n > 600 pick indices `round(i*(n-1)/599)`, i=0..599 (JS round = half up).

## 9. Tremor (tremor_rest, tremor_postural; TremorFeatures)
Landmarks index tip (8) and wrist (0): `x/scale`, `y/scale` from hand frames, resampled on the grid `t0, t0+1000/fps, ... <= t_last`
(fps = measured fps) by linear interpolation between neighbouring hand frames. Need >= 16 samples, else zeros.
Welch per signal (4 signals: x8, y8, x0, y0): segLen `L = min(n, round(4*fs))` (shorter recordings use one segment of n),
step `floor(L/2)` (50% overlap), Hann `w[i] = 0.5-0.5cos(2*pi*i/(L-1))`, per-segment least-squares linear detrend,
direct DFT, `P[k] = |X_k|^2/(fs*sum w^2)`, doubled except k=0 and (even L) Nyquist, averaged over segments.
`P = sum of the 4 PSDs`; band 3..min(12, fs/2) Hz inclusive; `peakHz` = argmax bin (first max); `bandPower = sum P*df`
(hand-scale^2); `restBandShare = (sum over 4..6 Hz inclusive) / bandPower`. Series = linearly detrended resampled index-tip x. `events = []`.

## 10. Live TapStream (browser)
Same filter + detector, per frame: skip frames without a hand (distance null); gap > 100 ms since last valid -> reset filter and detector segment;
non-increasing t ignored. Scale = median of last 300 wrist-MCP distances; threshold from p5/p95 of last 300 filtered values.
Agrees with analyze() within +/-1 tap at coverage >= 0.9 (tested); not mirrored in Python.

## 11. Synthetic recordings (synthRecording, mulberry32 seed)
Raised-cosine tap cycles: ITI_k = (1000/rateHz)(1 + itiJitter*(2u-1)); aperture = 0.05 + A_k*0.5*(1-cos(2*pi*phase)),
A_k = amplitude*max(0.1, 1 - decrementPerTap*k); label.taps = cycle mid-points (peak opening) with peak <= durationMs - ITI/4.
Missing frames: half in contiguous 0.4 s gaps, half random. Gaussian landmark noise; coords rounded to 5 dp.
Note: jitter is applied per cycle, so measured peak-to-peak itiCV ~ itiJitter/sqrt(6).

## 12. Cycle pipeline for open-close and pronation (TapFeatures, tapCount = cycles)
`cycleAnalysis(frames, scale, durationMs, {value, valueScale, minProminence})` = sections 3-6 with a different per-frame value.
Tap = defaults (`value = dist(lm4, lm8)`, `valueScale = scale`, threshold `prominenceThreshold`), byte-identical to before.
- **Open-close**: `value = mean_{i in 8,12,16,20} dist(lm_i, c)` with palm center `c = mean(lm0, lm5, lm9, lm13, lm17)` (2-D); divided by scale.
  Threshold floor 0.05 hand scales (as taps). Amplitude in hand scales; peaks = hand open.
- **Pronation-supination**: per hand frame, normal `n = (lm5-lm0) x (lm17-lm0)` (3-D incl. z), forearm axis `a = unit(lm9-lm0)`,
  `e1 = unit(zhat - (zhat.a) a)`, `e2 = a x e1`, `angle = atan2(n.e2, n.e1)` (radians, NaN if degenerate -> missing frame).
  Multiplied by -1 if most frames are labelled "Left" (mirror image). Unwrapped in time order (`acc += wrap(r - r_prev)`),
  centered on its median, `valueScale = 1`; threshold `max(0.25*(p95-p5), 10 deg in rad)`. Peaks = supination maxima.
  Output `meanAmplitude` (deg), `openSpeed`/`closeSpeed` (deg/s), event amplitudes and series (deg) are converted from radians.
- Quality: same rules; reason wording for too few cycles names the task.
- `analyze()` caps `events` and `series` at 600 and copies `rec.hand`.

## 13. Live CycleStream
TapStream generalized for `task` in tap/openclose/pronation (same push semantics: gap > 100 ms resets filter and detector segment,
non-increasing t ignored, running-median scale and p5-p95 of last 300 filtered values). Pronation unwraps frame to frame,
flips sign for a "Left" label, uses the 10 deg floor; `value` is reported in degrees. TapStream is unchanged.

## 14. Voice (pa-ta-ka) `analyzeVoice(pcm, sampleRate)`
1. Resample to 16 kHz: rate > 16k -> box-average each output sample's input span (anti-alias) then pick; rate < 16k -> linear interpolation.
2. Frames: 25 ms (400 samples) Hann, hop 10 ms (100 frames/s), FFT 512. Frame RMS; log-magnitude `log(1 + 10|X|)`;
   spectral flux = mean over bins of positive increase vs previous frame (the onset function).
3. Noise floor = p10 of frame RMS (min 1e-6); speech level = p95. Voice present iff level >= 1e-3 (-60 dBFS) and level >= noise + 10 dB,
   else 0 syllables and "could not hear" reason. Energy gate (dB) = noise + max(6, 0.3*(level - noise)).
4. Onset at frame k iff flux[k] > 0 is the maximum within +/-2 frames (ties -> earliest), flux[k] >= 1.5*median(flux within +/-25 frames)
   + 0.1*p99(flux), and some frame RMS in k..k+5 (50 ms) passes the gate. Onsets < 60 ms apart merge (stronger kept). Event time = k*10 ms.
5. Features: `syllables`; `rateHz = (n-1)/((t_last-t_first)/1000)`; `intervalCV` = CV of onset intervals;
   `rateChange = mean(first-half intervals)/mean(second-half intervals) - 1` (= second-half rate / first-half rate - 1; halves split at the
   mid-time of first and last onset; needs >= 2 intervals in each half, else 0).
6. Quality: `fps` = 100 (analysis frames/s), `coverage` = fraction of frames above the gate, `handScalePx = 0`.
   Not ok if: no samples or invalid rate; shorter than 2 s; no voice; fewer than 5 syllables (plain-language reasons).
7. `synthVoice`: per syllable a 12 ms decaying noise burst (amp 0.25) + vowel (harmonics 1..5 of f0 in 110-140 Hz, 1/h weights, 8 ms attack,
   40 ms decay, length min(140 ms, 0.65*interval), amp 0.2); first onset 50 ms; intervals (1000/rate)*(1 +/- 5%); rate moves linearly
   to `rateEndHz`; Gaussian background `noise` (default 0.002). Synthetic demo data.

## 15. Synthetic generators for Tier 3 tasks (synthRecording)
Cycles (rate, jitter, decrement) and the random stream are exactly as for taps. Per frame, raised = 0.5*(1-cos(2*pi*phase)).
- openclose: openness `o = min(1, A_k*raised)`; each finger joint (PIP, DIP, tip) moves from a fist point `mcp + k*(palmCenter-mcp)`
  (k = 0.3, 0.45, 0.6) to its open template position by `o`; still hand (rateHz 0) = open.
- pronation: hand rotated about the template y axis through the wrist by `theta = A_k*120deg*(raised-0.5)` (x' = x cos, z = x sin).
- tremor_rest / tremor_postural: whole hand displaced by `0.05*amplitude*s*sin(2*pi*f*t)` (x) and `0.03*amplitude*s*sin(2*pi*f*t+0.7)` (y),
  `f = tremorHz` (default 5 rest, 6 postural; 0 = still hand with landmark noise only).

## 16. Synthetic benchmark (fixtures/benchmark.json; `npx tsx scripts/benchmark.ts`)
Tap task, 10 s, rateHz 1..5 step 0.5 x fps 15/30/60 x noise 0.002/0.006 x seeds 1..3 = 162 cases;
`true_taps` = synth label count, `measured_taps` = analyze tapCount. Summary `mae`, `max_abs_err`, `n`, plus `by_fps`.
Current result: fps 30 and 60 exact (mae 0, max 0); fps 15 undercounts rates >= 3.5 Hz (fewer than ~4 samples per cycle;
One-Euro smoothing + hysteresis merge cycles), overall mae 1.77, max 30. 15 fps recordings already fail quality (min 20 fps).
