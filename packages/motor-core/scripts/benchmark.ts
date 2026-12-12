// Writes ../../fixtures/benchmark.json (synthetic tap-count benchmark). Run: npx tsx scripts/benchmark.ts
import { writeFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { runBenchmark } from "../src/index";

const out = resolve(dirname(fileURLToPath(import.meta.url)), "../../../fixtures/benchmark.json");
const b = runBenchmark();
writeFileSync(out, JSON.stringify(b, null, 1) + "\n");
for (const [fps, v] of Object.entries(b.by_fps)) console.log(`  fps=${fps}: n=${v.n} mae=${v.mae.toFixed(4)} max_abs_err=${v.max_abs_err}`);
const bad = b.cases.filter((c) => c.abs_err > 0);
console.log(`n=${b.n} mae=${b.mae.toFixed(4)} max_abs_err=${b.max_abs_err} nonzero=${bad.length}`);
for (const c of bad) console.log(`  rate=${c.rateHz} fps=${c.fps} noise=${c.noise} seed=${c.seed} true=${c.true_taps} measured=${c.measured_taps}`);
console.log(`wrote ${out}`);
