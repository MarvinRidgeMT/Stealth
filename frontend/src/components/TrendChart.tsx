"use client";
import { CartesianGrid, Legend, Line, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";

export type TrendPoint = { t: number; left?: number | null; right?: number | null; any?: number | null };

// Hands differ by hue and dash. Both colors reach 3:1+ against white (non-text contrast).
const SERIES = [
  { key: "right", name: "Right hand", color: "#0e6e66", dash: undefined },
  { key: "left", name: "Left hand", color: "#9a6400", dash: "6 4" },
  { key: "any", name: "Hand not recorded", color: "#4a6168", dash: "2 3" },
] as const;

const day = (t: number) => new Date(t).toLocaleDateString(undefined, { month: "short", day: "numeric" });

export function TrendChart({ data, title, unit }: { data: TrendPoint[]; title: string; unit: string }) {
  const present = SERIES.filter((s) => data.some((d) => d[s.key] != null));
  return (
    <figure className="flex flex-col gap-2">
      <figcaption className="font-semibold">{title}</figcaption>
      <div className="h-64 w-full">
        <ResponsiveContainer width="100%" height="100%">
          <LineChart data={data} margin={{ top: 8, right: 12, bottom: 4, left: 0 }}>
            <CartesianGrid stroke="#cbd8d6" strokeDasharray="2 4" vertical={false} />
            <XAxis dataKey="t" type="number" scale="time" domain={["dataMin", "dataMax"]} tickFormatter={day} stroke="#4a6168" fontSize={13} />
            <YAxis stroke="#4a6168" fontSize={13} width={48} label={{ value: unit, angle: -90, position: "insideLeft", fill: "#4a6168", fontSize: 13 }} />
            <Tooltip
              labelFormatter={(t) =>
                new Date(Number(t)).toLocaleString(undefined, { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" })
              }
            />
            <Legend />
            {present.map((s) => (
              <Line
                key={s.key}
                type="linear"
                dataKey={s.key}
                name={s.name}
                stroke={s.color}
                strokeWidth={2.5}
                strokeDasharray={s.dash}
                dot={{ r: 3 }}
                connectNulls
                isAnimationActive={false}
              />
            ))}
          </LineChart>
        </ResponsiveContainer>
      </div>
      <p className="sr-only">
        Line chart of {title.toLowerCase()} for {data.length} checks, from {day(data[0].t)} to {day(data[data.length - 1].t)}.
      </p>
    </figure>
  );
}
