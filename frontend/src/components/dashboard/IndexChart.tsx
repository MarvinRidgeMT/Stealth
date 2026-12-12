"use client";
import { CartesianGrid, ComposedChart, Line, ReferenceArea, ReferenceLine, ResponsiveContainer, Scatter, Tooltip, XAxis, YAxis } from "recharts";
import type { IndexPoint } from "@/lib/api";
import { CHART } from "@/lib/chartTheme";

const day = (t: number) => new Date(t).toLocaleDateString(undefined, { month: "short", day: "numeric" });

/**
 * Motor index over time. 0 = the person's own baseline, higher = better movement (a z-score composite, not a %).
 * The shaded band is normal day-to-day variation (+/- the index MDC95); points outside it are drawn as diamonds.
 */
export function IndexChart({ series, mdc }: { series: IndexPoint[]; mdc?: number }) {
  const data = series
    .map((p) => ({ t: new Date(p.recorded_at).getTime(), index: p.index, kind: p.kind }))
    .filter((p) => Number.isFinite(p.t) && Number.isFinite(p.index))
    .sort((a, b) => a.t - b.t);
  const band = mdc && Number.isFinite(mdc) ? mdc : null;
  const outside = band ? data.filter((d) => Math.abs(d.index) > band) : [];
  // Full checks carry the trend; quick checks are taken at any time after a dose, so they are shown as dots only.
  const full = data.filter((d) => d.kind !== "quick");
  const quick = data.filter((d) => d.kind === "quick");
  if (!data.length) return <p className="text-slate">No checks to chart yet.</p>;
  return (
    <figure className="flex flex-col gap-2">
      <p className="text-sm font-semibold text-slate">Movement index: up is better, 0 is your usual</p>
      <div className="h-72 w-full">
        <ResponsiveContainer width="100%" height="100%">
          <ComposedChart margin={{ top: 8, right: 16, bottom: 4, left: 4 }}>
            <CartesianGrid stroke={CHART.line} strokeDasharray="2 4" vertical={false} />
            {band ? <ReferenceArea y1={-band} y2={band} fill={CHART.mist} fillOpacity={0.9} ifOverflow="extendDomain" /> : null}
            <ReferenceLine y={0} stroke={CHART.slate} strokeDasharray="4 3" label={{ value: "0 = your usual", position: "insideTopLeft", fill: CHART.slate, fontSize: CHART.font }} />
            <XAxis dataKey="t" type="number" scale="time" domain={["dataMin", "dataMax"]} tickFormatter={day} stroke={CHART.slate} fontSize={CHART.font} />
            <YAxis stroke={CHART.slate} fontSize={CHART.font} width={44} />
            <Tooltip
              labelFormatter={(t) => new Date(Number(t)).toLocaleString(undefined, { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" })}
              formatter={(v: number) => [v.toFixed(2), "Movement index"]}
            />
            {quick.length ? <Scatter data={quick} dataKey="index" fill={CHART.slate} fillOpacity={0.55} isAnimationActive={false} name="Quick check" /> : null}
            <Line data={full.length ? full : data} dataKey="index" type="linear" stroke={CHART.teal} strokeWidth={2.5} dot={{ r: 4, fill: CHART.teal }} isAnimationActive={false} name="Full check" />
            {outside.length ? <Scatter data={outside} dataKey="index" fill={CHART.alert} shape="diamond" isAnimationActive={false} name="Outside normal variation" /> : null}
          </ComposedChart>
        </ResponsiveContainer>
      </div>
      <figcaption className="flex flex-wrap gap-x-5 gap-y-1 text-sm text-slate">
        <span className="inline-flex items-center gap-2">
          <span aria-hidden="true" className="inline-block h-1 w-5 rounded-full bg-teal" /> Full checks
        </span>
        <span className="inline-flex items-center gap-2">
          <span aria-hidden="true" className="inline-block h-2.5 w-2.5 rounded-full bg-slate/60" /> Quick checks, any time after a dose
        </span>
        <span className="inline-flex items-center gap-2">
          <span aria-hidden="true" className="inline-block h-3 w-5 rounded-sm bg-mist ring-1 ring-line" /> Normal day-to-day variation
        </span>
        <span className="inline-flex items-center gap-2">
          <span aria-hidden="true" className="inline-block h-3 w-3 rotate-45 bg-alert" /> Check outside that range ({outside.length})
        </span>
      </figcaption>
      <p className="sr-only">
        Movement index for {data.length} checks from {day(data[0].t)} to {day(data[data.length - 1].t)}. {outside.length} checks fall outside normal
        day-to-day variation.
      </p>
    </figure>
  );
}
