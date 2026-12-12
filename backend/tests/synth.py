"""Test utility: Python synthetic tap recording (mirrors the idea of motor-core synthRecording)."""
import math
import random


def synth_tap_recording(rate_hz=3.0, duration_ms=10000, fps=30, amplitude=1.0, hand_scale_px=120,
                        decrement_per_tap=0.0, coverage=1.0, noise=0.002, seed=1):
    rng = random.Random(seed)
    scale = hand_scale_px / 640.0  # normalized image units (motor-core: handScalePx = scale * 640)
    n = int(duration_ms * fps / 1000)
    frames = []
    for i in range(n):
        t = i * 1000.0 / fps
        if coverage < 1.0 and rng.random() > coverage:
            frames.append({"t": t})
            continue
        phase = 2 * math.pi * rate_hz * t / 1000.0
        tap_idx = int(rate_hz * t / 1000.0)
        amp = amplitude * max(0.05, 1 - decrement_per_tap * tap_idx)
        # distance oscillates between ~0.05 (closed) and amp (open); closed at t=0
        d = 0.05 + amp * (1 - math.cos(phase)) / 2
        wrist = (0.5, 0.8)
        lms = [{"x": wrist[0] + rng.gauss(0, noise), "y": wrist[1] + rng.gauss(0, noise), "z": 0.0} for _ in range(21)]
        lms[0] = {"x": wrist[0], "y": wrist[1], "z": 0.0}
        lms[9] = {"x": wrist[0], "y": wrist[1] - scale, "z": 0.0}  # middle MCP: hand scale
        base = (wrist[0] + 0.3 * scale, wrist[1] - 1.2 * scale)
        lms[4] = {"x": base[0] + rng.gauss(0, noise), "y": base[1] + rng.gauss(0, noise), "z": 0.0}
        lms[8] = {"x": base[0] + rng.gauss(0, noise), "y": base[1] - d * scale + rng.gauss(0, noise), "z": 0.0}
        frames.append({"t": t, "hand": {"landmarks": lms, "handedness": "Right", "score": 0.95}})
    return {"version": 1, "task": "tap", "hand": "right", "fps": fps, "durationMs": duration_ms, "frames": frames}
