"use client";
import type { Analysis, TapFeatures } from "@motorprint/core";
import { MovementPrint } from "@/components/day/MovementPrint";
import { Disclaimer } from "@/components/Disclaimer";
import { fmt, tapFeatures } from "@/lib/format";
import { useI18n } from "@/lib/i18n";
import type { ReactNode } from "react";

type T = ReturnType<typeof useI18n>["t"];

function Measure({ label, value, note }: { label: string; value: string; note: string }) {
  return (
    <div className="flex flex-col gap-1 border-t-2 border-ink pt-3">
      <dt className="text-[0.95rem] text-slate">{label}</dt>
      <dd className="font-display text-5xl font-normal tracking-tight text-ink">{value}</dd>
      <dd className="text-[0.95rem] text-slate">{note}</dd>
    </div>
  );
}

const MIN_TAPS = 3;

function rhythmNote(f: TapFeatures, t: T) {
  if (f.tapCount < MIN_TAPS || !Number.isFinite(f.itiCV)) return t("result.rhythmFew");
  return t("result.rhythmNote", { pct: fmt.pct(f.itiCV) });
}

function sizeNote(f: TapFeatures, t: T) {
  if (f.tapCount < MIN_TAPS || !Number.isFinite(f.decrementRatio)) return t("result.sizeFew");
  const r = f.decrementRatio;
  const pct = Math.round(r * 100);
  if (pct >= 95 && pct <= 105) return t("result.sizeSame");
  return pct < 100 ? t("result.sizeSmaller", { pct }) : t("result.sizeBigger", { pct });
}

export function SeriesSketch({ analysis }: { analysis: Analysis }) {
  const { t: tr } = useI18n();
  const { t, v } = analysis.series ?? { t: [], v: [] };
  if (!t?.length || t.length !== v.length) return null;
  const W = 600;
  const H = 120;
  const t0 = t[0];
  const t1 = t[t.length - 1] || t0 + 1;
  let lo = Infinity;
  let hi = -Infinity;
  for (const val of v) {
    if (Number.isFinite(val)) {
      lo = Math.min(lo, val);
      hi = Math.max(hi, val);
    }
  }
  if (!Number.isFinite(lo) || hi === lo) return null;
  const X = (tt: number) => 4 + ((tt - t0) / (t1 - t0)) * (W - 8);
  const Y = (vv: number) => H - 6 - ((vv - lo) / (hi - lo)) * (H - 20);
  const d = t
    .map((tt, i) => (Number.isFinite(v[i]) ? `${X(tt).toFixed(1)},${Y(v[i]).toFixed(1)}` : null))
    .filter(Boolean)
    .join(" L");
  return (
    <figure className="border-t border-white/35 pt-3">
      <svg viewBox={`0 0 ${W} ${H}`} className="h-auto w-full" role="img" aria-label={tr("result.sketchLabel", { n: analysis.events.length })}>
        {analysis.events.map((e, i) => (
          <line key={i} x1={X(e.t)} x2={X(e.t)} y1={2} y2={H - 2} stroke="#ff9a5c" strokeOpacity="0.35" />
        ))}
        <path d={`M${d}`} fill="none" stroke="#ff9a5c" strokeWidth="2" strokeLinejoin="round" />
      </svg>
      <figcaption className="mt-1 text-sm text-white/75">{tr("result.sketchCaption")}</figcaption>
    </figure>
  );
}

export function ResultCard({
  analysis,
  handLabel,
  actions,
  next,
  notice,
}: {
  analysis: Analysis;
  handLabel: string;
  actions?: ReactNode;
  /** What to make of the result, shown between the numbers and the buttons. */
  next?: ReactNode;
  /** Optional warning, e.g. the camera saw the other hand. */
  notice?: string;
}) {
  const { t } = useI18n();
  const f = tapFeatures(analysis);
  const q = analysis.quality;
  return (
    <section aria-labelledby="result-title" className="flex flex-col gap-7">
      <div className="bleed on-panel flex flex-col gap-6 bg-panel py-8 text-white">
      <div className="flex flex-col gap-1">
        <h2 id="result-title" tabIndex={-1} className="text-4xl font-normal sm:text-5xl">
          {t("result.title", { hand: handLabel })}
        </h2>
        <p className="text-lg">{t("result.notScore")}</p>
      </div>
      <div className="grid items-center gap-x-14 gap-y-8 lg:grid-cols-[minmax(0,1fr)_minmax(0,24rem)]">
        <div className="flex min-w-0 flex-col gap-6">
        {f ? (
          <p>
            <span className="block text-lg font-semibold">{t("result.taps")}</span>
            <span className="block font-display text-9xl font-normal tracking-tight leading-none text-signal">{f.tapCount}</span>
            <span className="mt-2 block">{t("result.tapsNote", { rate: fmt.num(f.rateHz) })}</span>
          </p>
        ) : null}
        <SeriesSketch analysis={analysis} />
        </div>
        {analysis.events.length ? (
          <figure className="order-first lg:order-none">
            <MovementPrint
              taps={analysis.events}
              durationMs={Math.max(10_000, Math.ceil((analysis.series.t.at(-1) ?? 0) / 10_000 - 0.05) * 10_000)}
              label={t("print.label", { n: analysis.events.length })}
              className="mx-auto h-auto w-full max-w-[24rem] text-signal"
            />
            <figcaption className="mt-3 text-base">{t("print.how")}</figcaption>
          </figure>
        ) : null}
      </div>
      </div>

      {!q.ok ? (
        <div className="rounded-[var(--radius-control)] border-l-4 border-signal bg-signal-soft px-4 py-3">
          <p className="font-semibold">{t("result.lessAccurate")}</p>
          {q.reasons.length ? (
            // Quality reasons come from the measuring code in English.
            <ul lang="en" className="mt-1 list-disc pl-5 text-[0.95rem]">
              {q.reasons.map((r) => (
                <li key={r}>{r}</li>
              ))}
            </ul>
          ) : (
            <p className="mt-1 text-[0.95rem]">{t("result.viewNotIdeal")}</p>
          )}
        </div>
      ) : null}

      {notice ? (
        <p role="status" className="rounded-[var(--radius-control)] border-l-4 border-signal bg-signal-soft px-4 py-3 font-semibold">
          {notice}
        </p>
      ) : null}

      {f ? (
        <dl className="grid gap-x-10 gap-y-6 md:grid-cols-3">
          <Measure
            label={t("result.speed")}
            value={`${fmt.num(f.rateHz)}/s`}
            note={f.hesitations > 0 ? (f.hesitations === 1 ? t("result.pause1") : t("result.pauses", { n: f.hesitations })) : t("result.noPauses")}
          />
          <Measure label={t("result.rhythm")} value={f.tapCount < MIN_TAPS ? "–" : fmt.pct(f.itiCV)} note={rhythmNote(f, t)} />
          <Measure
            label={t("result.sizeChange")}
            value={f.tapCount < MIN_TAPS ? "–" : fmt.signedPct(f.decrementSlopePct)}
            note={sizeNote(f, t)}
          />
        </dl>
      ) : (
        <p>{t("result.noTapSummary")}</p>
      )}

      <p className="text-[0.95rem] text-slate">
        {t("result.quality", { fps: Math.round(q.fps), pct: fmt.pct(q.coverage) })}
      </p>

      {next}

      {actions ? <div className="flex flex-wrap gap-3">{actions}</div> : null}

      <Disclaimer />
    </section>
  );
}
