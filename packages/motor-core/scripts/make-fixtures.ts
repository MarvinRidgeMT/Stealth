// Writes ../../fixtures/<name>.json = { recording, expected } for the Python mirror to check against.
// Run: npm run fixtures (from packages/motor-core)
import { mkdirSync, writeFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { analyze, synthRecording, SYNTHETIC_LABEL } from "../src/index";
import type { SynthOpts } from "../src/index";

const outDir = resolve(dirname(fileURLToPath(import.meta.url)), "../../../fixtures");
mkdirSync(outDir, { recursive: true });

const cases: Record<string, SynthOpts> = {
  normal_3hz: { rateHz: 3, seed: 101 },
  slowed_1_5hz: { rateHz: 1.5, seed: 102 },
  small_amp: { amplitude: 0.4, seed: 103 },
  decrement: { decrementPerTap: 0.025, seed: 104 },
  irregular: { itiJitter: 0.4, seed: 105 },
  lowfps_15: { fps: 15, seed: 106 },
  gappy_cov90: { coverage: 0.9, seed: 107 },
  tremor_rest_5hz: { task: "tremor_rest", tremorHz: 5, seed: 108 },
};

for (const [name, opts] of Object.entries(cases)) {
  const recording = synthRecording({ task: "tap", durationMs: 10000, ...opts });
  const expected = analyze(recording);
  const file = resolve(outDir, `${name}.json`);
  writeFileSync(file, JSON.stringify({ name, note: SYNTHETIC_LABEL, synth: opts, recording, expected }) + "\n");
  const f = expected.features as unknown as Record<string, number>;
  console.log(`${name}: ${Object.entries(f).map(([k, v]) => `${k}=${Math.round(v * 1000) / 1000}`).join(" ")}`);
}
console.log(`wrote ${Object.keys(cases).length} fixtures to ${outDir}`);
