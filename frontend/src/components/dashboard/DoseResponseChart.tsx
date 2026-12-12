"use client";
import { Area, CartesianGrid, ComposedChart, Line, ReferenceLine, ResponsiveContainer, Scatter, Tooltip, XAxis, YAxis } from "recharts";
import type { DoseResponse } from "@/lib/api";
import { CHART } from "@/lib/chartTheme";

const hrs = (h: number) => (h < 1 ? `~${Math.round(h * 60)} min` : `~${h.toFixed(1)} h`);

/** Hours since the last dose (x) against the movement index (y): checks as dots, the fitted curve, and its range. */
export function DoseResponseChart({ dr }: { dr: DoseResponse }) {
  const curve = dr.curve.map((c) => ({ h: c.h, fit: c.fit, band: [c.lo, c.hi] as [number, number] }));
  const points = dr.points.map((p) => ({ h: p.hours_since_dose, index: p.index }));
  const on = dr.time_to_on_h;
  const off = dr.wearing_off_h;
  return (
    <figure className="flex flex-col gap-3">
      <p className="text-sm font-semibold text-slate">Movement index: up is better, 0 is your usual</p>
      <div className="h-80 w-full">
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
              label={{ value: "Hours since medication", position: "insideBottom", offset: -12, fill: CHART.slate, fontSize: CHART.font }}
            />
            <YAxis stroke={CHART.slate} fontSize={CHART.font} width={44} />
            <Tooltip formatter={(v: number | number[]) => (Array.isArray(v) ? `${v[0].toFixed(2)} to ${v[1].toFixed(2)}` : v.toFixed(2))} labelFormatter={(h) => `${Number(h).toFixed(1)} h after a dose`} />
            <Area data={curve} dataKey="band" type="monotone" stroke="none" fill={CHART.teal} fillOpacity={0.15} isAnimationActive={false} name="Likely range" />
            <Line data={curve} dataKey="fit" type="monotone" stroke={CHART.teal} strokeWidth={3} dot={false} isAnimationActive={false} name="Usual pattern" />
            <Scatter data={points} dataKey="index" fill={CHART.ink} isAnimationActive={false} name="Check" />
            {on != null ? (
              <ReferenceLine x={on} stroke={CHART.leftHand} strokeWidth={2} strokeDasharray="6 4" label={{ value: "starts working", position: "top", fill: CHART.ink, fontSize: CHART.font }} />
            ) : null}
            {off != null ? (
              <ReferenceLine x={off} stroke={CHART.alert} strokeWidth={2} strokeDasharray="6 4" label={{ value: "fades", position: "top", fill: CHART.ink, fontSize: CHART.font }} />
            ) : null}
          </ComposedChart>
        </ResponsiveContainer>
      </div>
      <figcaption className="grid gap-3 sm:grid-cols-2">
        <p className="border-l-4 border-amber pl-3">
          {on != null ? (
            <>
              Usually starts working after <strong>{hrs(on)}</strong>
            </>
          ) : (
            "Not enough checks yet to see when it starts working."
          )}
        </p>
        <p className="border-l-4 border-alert pl-3">
          {off != null ? (
            <>
              Effect usually fades after <strong>{hrs(off)}</strong>
            </>
          ) : (
            "Not enough later checks yet to see when the effect fades."
          )}
        </p>
      </figcaption>
      <p className="text-sm text-slate">
        Each dot is one check. The line is the usual pattern across all doses and the shaded area is its likely range. This describes past checks; it is
        not advice about when to take medication.
      </p>
    </figure>
  );
}
