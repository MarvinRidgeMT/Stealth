"use client";
import { Area, CartesianGrid, ComposedChart, Line, ReferenceLine, ResponsiveContainer, Scatter, Tooltip, XAxis, YAxis } from "recharts";
import type { DoseResponse } from "@/lib/api";
import { CHART } from "@/lib/chartTheme";
import { useI18n } from "@/lib/i18n";
import { ChartDataTable } from "./DataTable";

/** Hours since the last dose (x) against the movement index (y): checks as dots, the fitted curve, and its range. */
export function DoseResponseChart({ dr }: { dr: DoseResponse }) {
  const { t } = useI18n();
  const hrs = (h: number) => (h < 1 ? t("chart.min", { n: Math.round(h * 60) }) : t("chart.hours", { n: h.toFixed(1) }));
  const curve = dr.curve.map((c) => ({ h: c.h, fit: c.fit, band: [c.lo, c.hi] as [number, number] }));
  const points = dr.points.map((p) => ({ h: p.hours_since_dose, index: p.index }));
  const on = dr.time_to_on_h;
  const off = dr.wearing_off_h;
  return (
    <figure className="flex flex-col gap-3">
      <p className="text-sm font-semibold text-slate">{t("chart.indexAxis")}</p>
      <div className="h-80 w-full" aria-hidden="true">
        <ResponsiveContainer width="100%" height="100%">
          <ComposedChart margin={{ top: 28, right: 16, bottom: 18, left: 4 }}>
            <CartesianGrid stroke={CHART.line} strokeDasharray="2 4" vertical={false} />
            <XAxis
              dataKey="h"
              type="number"
              domain={[0, "dataMax"]}
              stroke={CHART.slate}
              fontSize={CHART.font}
              tickFormatter={(h: number) => `${h} h`}
              label={{ value: t("chart.hoursAxis"), position: "insideBottom", offset: -12, fill: CHART.slate, fontSize: CHART.font }}
            />
            <YAxis stroke={CHART.slate} fontSize={CHART.font} width={44} />
            <Tooltip
              formatter={(v: number | number[]) => (Array.isArray(v) ? t("chart.range", { lo: v[0].toFixed(2), hi: v[1].toFixed(2) }) : v.toFixed(2))}
              labelFormatter={(h) => t("chart.afterDose", { h: Number(h).toFixed(1) })}
            />
            <Area data={curve} dataKey="band" type="monotone" stroke="none" fill={CHART.pen} fillOpacity={0.15} isAnimationActive={false} name={t("chart.likelyRange")} />
            <Line data={curve} dataKey="fit" type="monotone" stroke={CHART.pen} strokeWidth={3} dot={false} isAnimationActive={false} name={t("chart.usualPattern")} />
            <Scatter data={points} dataKey="index" fill={CHART.ink} isAnimationActive={false} name={t("chart.check")} />
            {on != null ? (
              <ReferenceLine x={on} stroke={CHART.leftHand} strokeWidth={2} strokeDasharray="6 4" label={{ value: t("chart.startsWorking"), position: "top", fill: CHART.ink, fontSize: CHART.font }} />
            ) : null}
            {off != null ? (
              <ReferenceLine x={off} stroke={CHART.alert} strokeWidth={2} strokeDasharray="6 4" label={{ value: t("chart.fades"), position: "top", fill: CHART.ink, fontSize: CHART.font }} />
            ) : null}
          </ComposedChart>
        </ResponsiveContainer>
      </div>
      <figcaption className="grid gap-3 sm:grid-cols-2">
        <p className="border-l-4 border-lefthand pl-3">
          {on != null ? (
            <>
              {t("chart.onAfter")} <strong>{hrs(on)}</strong>
            </>
          ) : (
            t("chart.onNone")
          )}
        </p>
        <p className="border-l-4 border-alert pl-3">
          {off != null ? (
            <>
              {t("chart.offAfter")} <strong>{hrs(off)}</strong>
            </>
          ) : (
            t("chart.offNone")
          )}
        </p>
      </figcaption>
      <p className="text-sm text-slate">{t("chart.drNote")}</p>
      <p className="sr-only">{t("chart.drSummary", { n: points.length })}</p>
      <ChartDataTable
        caption={t("chart.drTable")}
        cols={[t("chart.colHours"), t("chart.colValue")]}
        rows={[...points].sort((a, b) => a.h - b.h).map((p) => [p.h.toFixed(1), p.index.toFixed(2)])}
      />
    </figure>
  );
}
