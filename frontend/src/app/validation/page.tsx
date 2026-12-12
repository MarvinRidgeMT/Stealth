"use client";
import { analyze, SYNTHETIC_LABEL, synthRecording } from "@motorprint/core";
import { useCallback, useEffect, useState } from "react";
import { Disclaimer } from "@/components/Disclaimer";
import { SyntheticBadge } from "@/components/SyntheticBadge";
import { Button, Spinner } from "@/components/ui";
import { tapFeatures } from "@/lib/format";

type Row = { rate: number; fps: number; noise: number; truth: number; measured: number; err: number };

const RATES = [1, 2, 3, 4, 5];
const FPS = [15, 30];
const NOISE = [0.002, 0.01];

function runOne(rate: number, fps: number, noise: number, seed: number): Row {
  const rec = synthRecording({ task: "tap", rateHz: rate, fps, noise, durationMs: 10000, seed });
  const truth = rec.label?.taps?.length ?? Math.round(rate * 10);
  const f = tapFeatures(analyze(rec));
  const measured = f ? f.tapCount : 0;
  return { rate, fps, noise, truth, measured, err: measured - truth };
}

export default function ValidationPage() {
  const [rows, setRows] = useState<Row[]>([]);
  const [running, setRunning] = useState(false);

  const run = useCallback(() => {
    setRunning(true);
    setRows([]);
    const conditions = RATES.flatMap((r) => FPS.flatMap((f) => NOISE.map((n) => [r, f, n] as const)));
    let i = 0;
    const out: Row[] = [];
    // Run in small chunks so the page stays responsive.
    const step = () => {
      const end = Math.min(i + 4, conditions.length);
      for (; i < end; i++) {
        const [r, f, n] = conditions[i];
        out.push(runOne(r, f, n, 1000 + i));
      }
      setRows([...out]);
      if (i < conditions.length) window.setTimeout(step, 0);
      else setRunning(false);
    };
    window.setTimeout(step, 0);
  }, []);

  useEffect(() => {
    run();
  }, [run]);

  const abs = rows.map((r) => Math.abs(r.err));
  const mae = abs.length ? abs.reduce((a, b) => a + b, 0) / abs.length : NaN;
  const maxErr = abs.length ? Math.max(...abs) : NaN;
  const within1 = abs.length ? abs.filter((e) => e <= 1).length / abs.length : NaN;
  const done = !running && rows.length > 0;

  return (
    <div className="flex flex-col gap-8 pt-4">
      <div className="flex max-w-2xl flex-col gap-3">
        <h1 className="text-3xl font-extrabold sm:text-4xl">How accurate is the tap count?</h1>
        <p className="text-lg text-slate">
          This page creates hand movements with a known number of taps, then counts them with the same code the live test
          uses. It runs in your browser now. Speeds from 1 to 5 taps a second, at 15 and 30 frames a second, with light and
          heavy camera noise.
        </p>
      </div>

      <section aria-labelledby="bench-title" className="flex flex-col gap-4 rounded-[var(--radius-panel)] border border-line bg-card p-5 sm:p-7">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h2 id="bench-title" className="text-xl font-bold">Synthetic benchmark</h2>
          <SyntheticBadge />
        </div>

        <dl className="grid grid-cols-1 gap-4 sm:grid-cols-3" aria-live="polite">
          <Stat label="Average error" value={Number.isFinite(mae) ? `${mae.toFixed(2)} taps` : "–"} />
          <Stat label="Largest error" value={Number.isFinite(maxErr) ? `${maxErr} taps` : "–"} />
          <Stat label="Within ±1 tap" value={Number.isFinite(within1) ? `${Math.round(within1 * 100)}% of ${rows.length}` : "–"} />
        </dl>

        <div className="flex items-center gap-4">
          <Button variant="secondary" onClick={run} disabled={running}>
            Run again
          </Button>
          {running ? <Spinner label={`Running condition ${rows.length + 1} of 20…`} /> : done ? <p role="status" className="text-slate">Finished {rows.length} runs.</p> : null}
        </div>

        <div className="overflow-x-auto">
          <table className="w-full min-w-[34rem] text-left">
            <caption className="sr-only">True and measured tap counts for each synthetic condition</caption>
            <thead className="border-b border-line text-[0.95rem] text-slate">
              <tr>
                <th scope="col" className="py-2 pr-3 font-semibold">Data</th>
                <th scope="col" className="py-2 pr-3 text-right font-semibold">Taps per second</th>
                <th scope="col" className="py-2 pr-3 text-right font-semibold">Frame rate</th>
                <th scope="col" className="py-2 pr-3 text-right font-semibold">Noise</th>
                <th scope="col" className="py-2 pr-3 text-right font-semibold">True taps</th>
                <th scope="col" className="py-2 pr-3 text-right font-semibold">Measured</th>
                <th scope="col" className="py-2 text-right font-semibold">Error</th>
              </tr>
            </thead>
            <tbody className="font-mono">
              {rows.map((r, i) => (
                <tr key={i} className="border-b border-line last:border-0">
                  <td className="py-2 pr-3 font-sans text-sm text-slate">{SYNTHETIC_LABEL}</td>
                  <td className="py-2 pr-3 text-right">{r.rate}</td>
                  <td className="py-2 pr-3 text-right">{r.fps}</td>
                  <td className="py-2 pr-3 text-right">{r.noise === 0.002 ? "light" : "heavy"}</td>
                  <td className="py-2 pr-3 text-right">{r.truth}</td>
                  <td className="py-2 pr-3 text-right">{r.measured}</td>
                  <td className={`py-2 text-right ${Math.abs(r.err) > 1 ? "font-bold text-alert" : ""}`}>
                    {r.err > 0 ? `+${r.err}` : r.err}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      <div className="grid gap-4 md:grid-cols-2">
        <section aria-labelledby="slowmo-title" className="rounded-[var(--radius-panel)] border border-dashed border-line bg-card p-5 sm:p-7">
          <h2 id="slowmo-title" className="text-xl font-bold">Compared with slow-motion video</h2>
          <p className="mt-2 text-slate">Coming soon: live counts checked against taps counted by hand from slow-motion recordings.</p>
        </section>
        <section aria-labelledby="retest-title" className="rounded-[var(--radius-panel)] border border-dashed border-line bg-card p-5 sm:p-7">
          <h2 id="retest-title" className="text-xl font-bold">Same person, tested twice</h2>
          <p className="mt-2 text-slate">Coming soon: how closely two checks a few minutes apart agree (test–retest reliability).</p>
        </section>
      </div>

      <Disclaimer />
    </div>
  );
}

function Stat({ label, value }: { label: string; value: string }) {
  return (
    <div className="border-t-2 border-ink pt-2">
      <dt className="text-[0.95rem] text-slate">{label}</dt>
      <dd className="font-mono text-2xl font-medium">{value}</dd>
    </div>
  );
}
