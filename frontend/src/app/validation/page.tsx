"use client";
import { analyze, QUALITY, SYNTHETIC_LABEL, synthRecording } from "@motorprint/core";
import { useCallback, useEffect, useState } from "react";
import { Disclaimer } from "@/components/Disclaimer";
import { SyntheticBadge } from "@/components/SyntheticBadge";
import { ServerValidation } from "@/components/ServerValidation";
import { CounterLab } from "@/components/sample/CounterLab";
import { Button, Section, Spinner, Stat } from "@/components/ui";
import { tapFeatures } from "@/lib/format";
import { useI18n } from "@/lib/i18n";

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
  const { t } = useI18n();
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

  // The headline covers camera speeds the live test accepts; the slower one is reported on its own line below.
  const usable = rows.filter((r) => r.fps >= QUALITY.minFps);
  const slow = rows.filter((r) => r.fps < QUALITY.minFps).map((r) => Math.abs(r.err));
  const abs = usable.map((r) => Math.abs(r.err));
  const mae = abs.length ? abs.reduce((a, b) => a + b, 0) / abs.length : NaN;
  const maxErr = abs.length ? Math.max(...abs) : NaN;
  const within1 = abs.length ? abs.filter((e) => e <= 1).length / abs.length : NaN;
  const done = !running && rows.length > 0;

  return (
    <div className="flex flex-col gap-12">
      <CounterLab />

      <Section id="bench-title" title={t("val.bench")} lead={t("val.lead")} aside={<SyntheticBadge />}>
        <h3 className="text-xl font-bold">{t("val.accepted", { fps: Math.max(...FPS) })}</h3>
        <dl className="grid grid-cols-1 gap-4 sm:grid-cols-3" aria-live="polite">
          <Stat label={t("val.avgErr")} value={Number.isFinite(mae) ? t("val.taps", { n: mae.toFixed(2) }) : "–"} />
          <Stat label={t("val.maxErr")} value={Number.isFinite(maxErr) ? t("val.taps", { n: maxErr }) : "–"} />
          <Stat label={t("val.within1")} value={Number.isFinite(within1) ? t("val.pctOf", { pct: Math.round(within1 * 100), n: usable.length }) : "–"} />
        </dl>
        {done && slow.length ? (
          <p className="max-w-[62ch]">
            {t("val.slowLine", { fps: Math.min(...FPS), avg: (slow.reduce((a, b) => a + b, 0) / slow.length).toFixed(1), max: Math.max(...slow) })}
          </p>
        ) : null}

        <div className="flex items-center gap-4">
          <Button variant="secondary" onClick={run} disabled={running}>
            {t("val.runAgain")}
          </Button>
          {running ? (
            <Spinner label={t("val.running", { i: rows.length + 1 })} />
          ) : done ? (
            <p role="status" className="text-slate">
              {t("val.finished", { n: rows.length })}
            </p>
          ) : null}
        </div>

        <div className="overflow-x-auto" tabIndex={0} role="region" aria-label={t("common.scrollTable", { name: t("val.caption") })}>
          <table className="w-full min-w-[34rem] text-left">
            <caption className="sr-only">{t("val.caption")}</caption>
            <thead className="border-b border-line text-[0.95rem] text-slate">
              <tr>
                <th scope="col" className="py-2 pr-3 font-semibold">{t("val.colData")}</th>
                <th scope="col" className="py-2 pr-3 text-right font-semibold">{t("val.colRate")}</th>
                <th scope="col" className="py-2 pr-3 text-right font-semibold">{t("val.colFps")}</th>
                <th scope="col" className="py-2 pr-3 text-right font-semibold">{t("val.colNoise")}</th>
                <th scope="col" className="py-2 pr-3 text-right font-semibold">{t("val.colTrue")}</th>
                <th scope="col" className="py-2 pr-3 text-right font-semibold">{t("val.colMeasured")}</th>
                <th scope="col" className="py-2 text-right font-semibold">{t("val.colErr")}</th>
              </tr>
            </thead>
            <tbody className="font-mono">
              {rows.map((r, i) => (
                <tr key={i} className="border-b border-line last:border-0">
                  <td lang="en" className="py-2 pr-3 font-sans text-sm text-slate">
                    {SYNTHETIC_LABEL}
                  </td>
                  <td className="py-2 pr-3 text-right">{r.rate}</td>
                  <td className="py-2 pr-3 text-right">{r.fps}</td>
                  <td className="py-2 pr-3 text-right">{r.noise === 0.002 ? t("val.light") : t("val.heavy")}</td>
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
      </Section>

      <ServerValidation />

      <Disclaimer />
    </div>
  );
}

