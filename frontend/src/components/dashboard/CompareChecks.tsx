"use client";
import type { Analysis } from "@motorprint/core";
import { useMemo, useState } from "react";
import { Section } from "@/components/ui";
import type { Session, Summary } from "@/lib/api";
import { CHART, featureLabel, featureValue } from "@/lib/chartTheme";
import { tapFeatures, fmt } from "@/lib/format";
import { useI18n } from "@/lib/i18n";

type Hand = "left" | "right";
type Item = { key: string; s: Session; a: Analysis };
const FEATURES = ["rateHz", "meanAmplitude", "decrementRatio", "amplitudeCV", "itiCV"] as const;
const SHOW_MS = 10_000;

const selectClass = "min-h-14 w-full rounded-[var(--radius-control)] border-2 border-line bg-card px-3 pt-0.5 font-semibold text-ink";

/** Any two saved checks of the same hand: both traces on one scale, and each difference against normal variation. */
export function CompareChecks({ sessions, summary }: { sessions: Session[]; summary: Summary | null }) {
  const { t } = useI18n();
  const byHand = useMemo(() => {
    const out: Record<Hand, Item[]> = { left: [], right: [] };
    for (const s of sessions)
      (s.analyses ?? []).forEach((a, i) => {
        if (a.task === "tap" && a.hand && a.quality?.ok !== false && tapFeatures(a) && a.series?.t?.length) out[a.hand].push({ key: `${s.id}-${i}`, s, a });
      });
    for (const h of ["left", "right"] as const) out[h].sort((x, y) => x.s.recorded_at.localeCompare(y.s.recorded_at));
    return out;
  }, [sessions]);
  const hours = useMemo(() => new Map((summary?.index_series ?? []).map((p) => [String(p.session_id), p])), [summary]);
  const [hand, setHand] = useState<Hand>(byHand.right.length >= 2 ? "right" : "left");
  const [pick, setPick] = useState<{ a?: string; b?: string }>({});

  const items = byHand[hand];
  // Start with the first and the newest checks taken at a similar time after a dose, the pair the change flags use.
  const usual = items.filter((x) => hours.get(String(x.s.id))?.in_window === true);
  const pool = usual.length >= 2 ? usual : items;
  const A = items.find((x) => x.key === pick.a) ?? pool[0];
  const B = items.find((x) => x.key === pick.b) ?? pool[pool.length - 1];

  const wrap = (children: React.ReactNode) => (
    <Section id="cmp-title" title={t("cmp.title")} lead={t("cmp.lead")}>
      {children}
    </Section>
  );
  if (items.length < 2 || !A || !B) return wrap(<p className="text-slate">{t("cmp.need")}</p>);

  const fa = tapFeatures(A.a)! as unknown as Record<string, number>;
  const fb = tapFeatures(B.a)! as unknown as Record<string, number>;
  const ha = hours.get(String(A.s.id))?.hours_since_dose;
  const hb = hours.get(String(B.s.id))?.hours_since_dose;
  const timing = ha != null && hb != null && Math.abs(ha - hb) > 1;
  const top = Math.max(...A.a.series.v, ...B.a.series.v, 0.1);
  const W = 860;
  const H = 120;
  const path = (a: Analysis) => {
    const t0 = a.series.t[0];
    let pen = "M";
    let d = "";
    a.series.t.forEach((tt, i) => {
      const v = a.series.v[i];
      if (tt - t0 > SHOW_MS) return;
      if (!Number.isFinite(v)) {
        pen = "M";
        return;
      }
      d += `${pen}${(((tt - t0) / SHOW_MS) * W).toFixed(1)},${(H - 6 - (v / top) * (H - 14)).toFixed(1)}`;
      pen = "L";
    });
    return d;
  };
  const option = (x: Item) => {
    const h = hours.get(String(x.s.id))?.hours_since_dose;
    const kind = x.s.kind === "quick" ? t("dash.kindQuick") : x.s.kind === "retest" ? t("dash.kindRetest") : t("dash.kindFull");
    return `${fmt.dateTime(x.s.recorded_at)}, ${kind.toLowerCase()}${h != null ? `, ${t("glance.after", { v: t("chart.hours", { n: h.toFixed(1) }) })}` : ""}`;
  };
  const both = [
    { item: A, label: t("cmp.first"), slot: "a" as const, color: CHART.pen },
    { item: B, label: t("cmp.second"), slot: "b" as const, color: CHART.leftHand },
  ];

  return wrap(
    <>
      <div className="grid gap-4 md:grid-cols-[9rem_1fr_1fr]">
        <label className="flex flex-col gap-1 font-semibold">
          {t("cmp.hand")}
          <select
            className={selectClass}
            value={hand}
            onChange={(e) => {
              setHand(e.target.value as Hand);
              setPick({});
            }}
          >
            <option value="right">{t("common.right")}</option>
            <option value="left">{t("common.left")}</option>
          </select>
        </label>
        {both.map((b) => (
          <label key={b.slot} className="flex min-w-0 flex-col gap-1 font-semibold">
            {b.label}
            <select className={selectClass} value={b.item.key} onChange={(e) => setPick((p) => ({ ...p, a: A.key, b: B.key, [b.slot]: e.target.value }))}>
              {items.map((x) => (
                <option key={x.key} value={x.key}>
                  {option(x)}
                </option>
              ))}
            </select>
          </label>
        ))}
      </div>

      <figure className="flex flex-col gap-1" aria-label={t("cmp.trace")}>
        {both.map((b) => (
          <div key={b.slot} className="border-b border-line">
            <p className="text-base font-bold" style={{ color: b.color }}>
              {b.label}
            </p>
            <svg viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="none" className="h-24 w-full sm:h-28" aria-hidden="true">
              <path d={path(b.item.a)} fill="none" stroke={b.color} strokeWidth="2.5" strokeLinejoin="round" vectorEffect="non-scaling-stroke" />
            </svg>
          </div>
        ))}
        <figcaption className="text-base text-slate">{t("cmp.trace")}</figcaption>
      </figure>

      {timing ? <p className="border-l-4 border-signal bg-signal-soft px-4 py-3">{t("cmp.timing", { a: ha.toFixed(1), b: hb.toFixed(1) })}</p> : null}

      <div className="overflow-x-auto" tabIndex={0} role="region" aria-label={t("common.scrollTable", { name: t("cmp.caption") })}>
        <table className="w-full min-w-[40rem] text-left">
          <caption className="sr-only">{t("cmp.caption")}</caption>
          <thead className="border-b-2 border-ink text-base">
            <tr>
              <th scope="col" className="py-2 pr-3 font-semibold">{t("chg.colMeasure")}</th>
              <th scope="col" className="px-3 py-2 text-right font-semibold">{t("cmp.first")}</th>
              <th scope="col" className="px-3 py-2 text-right font-semibold">{t("cmp.second")}</th>
              <th scope="col" className="px-3 py-2 text-right font-semibold">{t("cmp.diff")}</th>
              <th scope="col" className="py-2 pl-3 font-semibold">{t("chg.colFlag")}</th>
            </tr>
          </thead>
          <tbody>
            {FEATURES.map((f) => {
              const d = fb[f] - fa[f];
              const m = summary?.mdc?.[f];
              const big = m != null && Number.isFinite(d) && Math.abs(d) > m;
              return (
                <tr key={f} className="border-b border-line last:border-0">
                  <th scope="row" className="py-2.5 pr-3 font-normal">{featureLabel(f, t)}</th>
                  <td className="px-3 py-2.5 text-right font-mono">{featureValue(f, fa[f])}</td>
                  <td className="px-3 py-2.5 text-right font-mono">{featureValue(f, fb[f])}</td>
                  <td className="px-3 py-2.5 text-right font-mono font-bold">{featureValue(f, d, true)}</td>
                  <td className="py-2.5 pl-3">{m == null ? "–" : big ? <strong className="text-alert">{t("chg.larger")}</strong> : <span className="text-slate">{t("chg.within")}</span>}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      {summary?.mdc_source === "placeholder" ? <p className="text-base text-slate">{t("cmp.estimate")}</p> : null}
    </>,
  );
}
