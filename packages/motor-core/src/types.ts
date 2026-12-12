// Shared contract for MotorPrint. Source of truth: docs/superpowers/plans/2026-12-12-motorprint.md
// Changing a type here affects motor-core, frontend and backend (Python mirror). Coordinate first.

export type Pt = { x: number; y: number; z: number };
export type Frame = {
  t: number; // ms since start
  hand?: { landmarks: Pt[]; handedness: "Left" | "Right"; score: number };
};
export type Task = "tap" | "openclose" | "pronation" | "tremor_rest" | "tremor_postural";
export type Recording = {
  version: 1;
  task: Task;
  hand: "left" | "right";
  fps: number;
  durationMs: number;
  frames: Frame[];
  label?: { taps?: number[]; condition?: "normal" | "slowed" | "small" | "irregular" };
};
export type Quality = { fps: number; coverage: number; handScalePx: number; ok: boolean; reasons: string[] };
export type TapFeatures = {
  tapCount: number; rateHz: number; meanAmplitude: number; amplitudeCV: number;
  decrementSlopePct: number; decrementRatio: number; itiMeanMs: number; itiCV: number;
  hesitations: number; openSpeed: number; closeSpeed: number; extraneousMotion: number;
};
export type TremorFeatures = { peakHz: number; bandPower: number; restBandShare: number };
export type VoiceFeatures = { syllables: number; rateHz: number; intervalCV: number; rateChange: number };
export type Analysis = {
  task: Task;
  hand?: "left" | "right"; // which hand was tested (backend groups summaries by hand)
  quality: Quality;
  features: TapFeatures | TremorFeatures;
  events: { t: number; amplitude: number }[];
  series: { t: number[]; v: number[] }; // downsampled, <= 600 points
};
export type SynthOpts = {
  task?: Task; // default "tap"
  hand?: "left" | "right";
  fps?: number; // default 30
  durationMs?: number; // default 10000
  rateHz?: number; // default 3
  amplitude?: number; // normalized by hand scale, default 1.0
  decrementPerTap?: number; // fractional amplitude loss per tap, default 0
  itiJitter?: number; // 0..1 fraction of ITI, default 0
  handScalePx?: number; // default 120 (in px for a 640x480 frame)
  coverage?: number; // fraction of frames with a hand, default 1
  noise?: number; // landmark noise in normalized units, default 0.002
  tremorHz?: number; // for tremor tasks
  seed?: number;
};
export const DISCLAIMER =
  "MotorPrint measures movement. It does not diagnose or give medication advice. Share results with your clinician.";
export const SYNTHETIC_LABEL = "Synthetic demo data";
