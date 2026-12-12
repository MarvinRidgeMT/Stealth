"use client";
import { CartesianGrid, ComposedChart, Line, ReferenceArea, ReferenceLine, ResponsiveContainer, Scatter, Tooltip, XAxis, YAxis } from "recharts";
import type { IndexPoint } from "@/lib/api";
import { CHART } from "@/lib/chartTheme";
import { useI18n } from "@/lib/i18n";
import { ChartDataTable } from "./DataTable";

const day = (t: number) => new Date(t).toLocaleDateString(undefined, { month: "short", day: "numeric" });

/**
 * Motor index over time. 0 = the person's own baseline, higher = better movement (a z-score composite, not a %).
 * The shaded band is normal day-to-day variation (+/- the index MDC95); points outside it are drawn as diamonds.
 */
export function IndexChart({ series, mdc }: { series: IndexPoint[]; mdc?: number }) {
  const { t } = useI18n();
  const data = series
    .map((p) => ({ t: new Date(p.recorded_at).getTime(), index: p.index, kind: p.kind }))
    .filter((p) => Number.isFinite(p.t) && Number.isFinite(p.index))
    .sort((a, b) => a.t - b.t);
  const band = mdc && Number.isFinite(mdc) ? mdc : null;
  const outside = band ? data.filter((d) => Math.abs(d.index) > band) : [];
  // Full checks carry the trend; quick checks are taken at any time after a dose, so they are shown as dots only.
  const full = data.filter((d) => d.kind !== "quick");
  const quick = data.filter((d) => d.kind === "quick");
  if (!data.length) return <p className="text-slate">{t("chart.noData")}</p>;
  return (
    <figure className="flex flex-col gap-2">
      <p className="text-sm font-semibold text-slate">{t("chart.indexAxis")}</p>
      {/* The SVG is hidden from screen readers; the summary and the table below carry the same information. */}
      <div className="h-72 w-full" aria-hidden="true">
        <ResponsiveContainer width="100%" height="100%">
          <ComposedChart margin={{ top: 8, right: 16, bottom: 4, left: 4 }}>
            <CartesianGrid stroke={CHART.line} strokeDasharray="2 4" vertical={false} />
            {band ? <ReferenceArea y1={-band} y2={band} fill={CHART.mist} fillOpacity={0.9} ifOverflow="extendDomain" /> : null}
            <ReferenceLine y={0} stroke={CHART.slate} strokeDasharray="4 3" label={{ value: t("chart.usual0"), position: "insideTopLeft", fill: CHART.slate, fontSize: CHART.font }} />
            <XAxis dataKey="t" type="number" scale="time" domain={["dataMin", "dataMax"]} tickFormatter={day} stroke={CHART.slate} fontSize={CHART.font} />
            <YAxis stroke={CHART.slate} fontSize={CHART.font} width={44} />
            <Tooltip
              labelFormatter={(t) => new Date(Number(t)).toLocaleString(undefined, { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" })}
              formatter={(v: number) => [v.toFixed(2), t("chart.index")]}
            />
            {quick.length ? <Scatter data={quick} dataKey="index" fill={CHART.slate} fillOpacity={0.55} isAnimationActive={false} name={t("dash.kindQuick")} /> : null}
            <Line data={full.length ? full : data} dataKey="index" type="linear" stroke={CHART.teal} strokeWidth={2.5} dot={{ r: 4, fill: CHART.teal }} isAnimationActive={false} name={t("dash.kindFull")} />
            {outside.length ? <Scatter data={outside} dataKey="index" fill={CHART.alert} shape="diamond" isAnimationActive={false} name={t("chart.normalBand")} /> : null}
          </ComposedChart>
        </ResponsiveContainer>
      </div>
      <figcaption className="flex flex-wrap gap-x-5 gap-y-1 text-sm text-slate">
        <span className="inline-flex items-center gap-2">
          <span aria-hidden="true" className="inline-block h-1 w-5 rounded-full bg-teal" /> {t("chart.fullChecks")}
        </span>
        <span className="inline-flex items-center gap-2">
          <span aria-hidden="true" className="inline-block h-2.5 w-2.5 rounded-full bg-slate/60" /> {t("chart.quickChecks")}
        </span>
        <span className="inline-flex items-center gap-2">
          <span aria-hidden="true" className="inline-block h-3 w-5 rounded-sm bg-mist ring-1 ring-line" /> {t("chart.normalBand")}
        </span>
        <span className="inline-flex items-center gap-2">
          <span aria-hidden="true" className="inline-block h-3 w-3 rotate-45 bg-alert" /> {t("chart.outside", { n: outside.length })}
        </span>
      </figcaption>
      <p className="sr-only">
        {t("chart.indexSummary", { n: data.length, from: day(data[0].t), to: day(data[data.length - 1].t), out: outside.length })}
      </p>
      <ChartDataTable
        caption={t("chart.indexTable")}
        cols={[t("chart.colDate"), t("chart.colKind"), t("chart.colValue")]}
        rows={data.map((d) => [
          new Date(d.t).toLocaleString(undefined, { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" }),
          d.kind === "quick" ? t("dash.kindQuick") : d.kind === "retest" ? t("dash.kindRetest") : t("dash.kindFull"),
          d.index.toFixed(2),
        ])}
      />
    </figure>
  );
}
