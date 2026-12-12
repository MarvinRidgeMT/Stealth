export type Pt = { x: number; y: number; z: number };
export type Frame = { t: number; hand?: { landmarks: Pt[]; handedness: "Left" | "Right"; score: number } };
export type Task = "tap" | "openclose" | "pronation" | "tremor_rest" | "tremor_postural";

export type Recording = {
  version: 1;
  task: Task;
  hand: "left" | "right";
  fps: number;
  durationMs: number;
  frames: Frame[];
  label?: { taps?: number[]; condition?: "normal" | "slowed" | "small" | "irregular"; synthetic?: boolean };
};

export type Quality = { fps: number; coverage: number; handScalePx: number; ok: boolean; reasons: string[] };

export type TapFeatures = {
  tapCount: number;
  rateHz: number;
  meanAmplitude: number;
  amplitudeCV: number;
  decrementSlopePct: number;
  decrementRatio: number;
  itiMeanMs: number;
  itiCV: number;
  hesitations: number;
  openSpeed: number;
  closeSpeed: number;
  extraneousMotion: number;
};

export type TremorFeatures = { peakHz: number; bandPower: number; restBandShare: number };
export type VoiceFeatures = { syllables: number; rateHz: number; intervalCV: number; rateChange: number };

export type Analysis = {
  task: Task;
  quality: Quality;
  features: TapFeatures | TremorFeatures;
  events: { t: number; amplitude: number }[];
  series: { t: number[]; v: number[] };
};

export const DISCLAIMER =
  "MotorPrint measures movement. It does not diagnose or give medication advice. Share results with your clinician.";

/** MediaPipe hand landmark indices used by the analysis. */
export const LM = {
  WRIST: 0,
  THUMB_TIP: 4,
  INDEX_MCP: 5,
  INDEX_TIP: 8,
  MIDDLE_MCP: 9,
  MIDDLE_TIP: 12,
  RING_MCP: 13,
  RING_TIP: 16,
  PINKY_MCP: 17,
  PINKY_TIP: 20,
} as const;
