import type { Look, View } from "./hand3d";

export type Sky = "night" | "dawn" | "day" | "dusk";
export type Moment = {
  id: string;
  sky: Sky;
  clock: string;
  short: string;
  title: [string, string];
  body: string;
  hand: { rateHz: number; amplitude: number; decrementPerTap: number; itiJitter: number; seed: number };
  look: Look;
};

const PAPER: Look["paper"] = [0.985, 0.95, 0.885];

/** One made-up morning around one dose. Only the movement settings are invented; every number shown is measured from them. */
export const MOMENTS: Moment[] = [
  {
    id: "before",
    sky: "night",
    clock: "7:50 AM",
    short: "Before the dose",
    title: ["Before", "the dose."],
    body: "Taps are small, slow and uneven, and they shrink as the ten seconds go on.",
    hand: { rateHz: 2.2, amplitude: 0.52, decrementPerTap: 0.02, itiJitter: 0.24, seed: 4 },
    look: { night: 1, sun: [-0.75, 0.1, 0.62], glow: [1, 0.56, 0.3], paper: PAPER, body: [0.045, 0.07, 0.155] },
  },
  {
    id: "starts",
    sky: "dawn",
    clock: "8:40 AM",
    short: "It starts to work",
    title: ["It starts", "to work."],
    body: "Forty minutes in, each tap opens wider and the rhythm begins to settle.",
    hand: { rateHz: 2.9, amplitude: 0.76, decrementPerTap: 0.008, itiJitter: 0.14, seed: 6 },
    look: { night: 1, sun: [-0.8, 0.35, 0.5], glow: [1, 0.62, 0.36], paper: PAPER, body: [0.15, 0.1, 0.2] },
  },
  {
    id: "best",
    sky: "day",
    clock: "10:00 AM",
    short: "At its best",
    title: ["At its", "best."],
    body: "Fast, wide and steady. Checks from this window are the ones MotorPrint compares from day to day.",
    hand: { rateHz: 3.7, amplitude: 1.02, decrementPerTap: 0.001, itiJitter: 0.05, seed: 9 },
    look: { night: 0, sun: [-0.4, 0.75, 0.55], glow: [0.83, 0.29, 0.08], paper: PAPER, body: [0.15, 0.1, 0.2] },
  },
  {
    id: "fades",
    sky: "dusk",
    clock: "12:10 PM",
    short: "It fades",
    title: ["Then it", "fades."],
    body: "A clinic visit catches one moment. This is the rest of the day, written down for your doctor.",
    hand: { rateHz: 2.6, amplitude: 0.6, decrementPerTap: 0.014, itiJitter: 0.18, seed: 12 },
    look: { night: 1, sun: [0.8, 0.2, 0.5], glow: [1, 0.6, 0.38], paper: PAPER, body: [0.19, 0.07, 0.13] },
  },
];

export const VIEW_WIDE: View = { turn: 0.62, yaw: -0.5, pitch: 0.12, size: 3.0, x: -0.42, y: 0.72 };
export const VIEW_TALL: View = { turn: 0.55, yaw: -0.5, pitch: 0.12, size: 3.15, x: -0.36, y: 0.8 };
