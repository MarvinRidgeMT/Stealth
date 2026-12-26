"use client";
import { useCallback, useEffect, useMemo, useState } from "react";
import { Alert, Button, Section, Spinner } from "@/components/ui";
import { ApiError, listDoses, type Dose, type DoseResponse, type IndexPoint } from "@/lib/api";
import { useI18n } from "@/lib/i18n";
import { ChartDataTable } from "./DataTable";

const H = 3600_000;
const dayKey = (d: Date) => new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
const clock = (t: number, lang: string) => new Date(t).toLocaleTimeString(lang, { hour: "numeric", minute: "2-digit" });

/**
 * One day on one line: doses, checks, and the hours after each dose between "usually starts working" and "usually
 * fades" (from the medication timeline). Descriptive only.
 */
export function DayTimeline({ patientId, series, dr, version }: { patientId: string; series: IndexPoint[]; dr: DoseResponse | null; version: number }) {
  const { t, lang } = useI18n();
  const [doses, setDoses] = useState<Dose[] | null>(null);
  const [err, setErr] = useState("");
  const [pos, setPos] = useState(0); // 0 = newest day
  const load = useCallback(async () => {
    setErr("");
    try {
      setDoses(await listDoses(patientId));
    } catch (e) {
      setErr(e instanceof ApiError ? e.message : t("dose.loadFail"));
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps -- t only changes the fallback text
  }, [patientId]);
  useEffect(() => {
    void load();
  }, [load, version]);

  const days = useMemo(() => {
    const keys = new Set<number>();
    for (const d of doses ?? []) keys.add(dayKey(new Date(d.taken_at)));
    for (const p of series) keys.add(dayKey(new Date(p.recorded_at)));
    return [...keys].filter(Number.isFinite).sort((a, b) => b - a);
  }, [doses, series]);

  const section = (children: React.ReactNode) => (
    <Section id="day-title" title={t("day.title")} lead={t("day.lead")}>
      {children}
    </Section>
  );
  if (err) return section(<Alert title={t("dose.loadFail")} action={<Button onClick={load}>{t("common.tryAgain")}</Button>}>{err}</Alert>);
  if (!doses) return section(<Spinner label={t("dose.loading")} />);
  if (!days.length) return section(<p className="text-slate">{t("day.none")}</p>);

  const at = Math.min(pos, days.length - 1);
  const start = days[at];
  const next = new Date(start);
  next.setDate(next.getDate() + 1);
  const end = next.getTime();
  const inDay = (iso: string) => {
    const x = new Date(iso).getTime();
    return x >= start && x < end;
  };
  const taken = doses.filter((d) => inDay(d.taken_at)).sort((a, b) => a.taken_at.localeCompare(b.taken_at));
  const checks = series.filter((p) => inDay(p.recorded_at)).sort((a, b) => a.recorded_at.localeCompare(b.recorded_at));

  // Show the part of the day that holds something, in whole hours, never less than 12 hours wide.
  const on = dr?.time_to_on_h ?? null;
  const off = dr?.wearing_off_h ?? null;
  const known = on != null && off != null && off > on;
  const times = [...taken.map((d) => new Date(d.taken_at).getTime(), lang), ...checks.map((c) => new Date(c.recorded_at).getTime())];
  let lo = Math.max(start, Math.floor((Math.min(...times) - H / 2) / H) * H);
  let hi = Math.min(end, Math.ceil((Math.max(...times, ...(known ? taken.map((d) => new Date(d.taken_at).getTime() + off * H) : [])) + H / 2) / H) * H);
  if (hi - lo < 12 * H) {
    hi = Math.min(end, lo + 12 * H);
    lo = Math.max(start, hi - 12 * H);
  }

  const W = 860;
  const TOP = 44;
  const BASE = 236;
  const x = (ms: number) => 14 + ((ms - lo) / (hi - lo)) * (W - 28);
  const all = series.map((p) => p.index).filter(Number.isFinite);
  const min = Math.min(...all, 0);
  const max = Math.max(...all, 0);
  const y = (v: number) => BASE - 22 - ((v - min) / (max - min || 1)) * (BASE - TOP - 54);
  const step = (hi - lo) / H > 14 ? 3 : 2;
  const hours: number[] = [];
  for (let h = lo; h <= hi; h += H) if (new Date(h).getHours() % step === 0) hours.push(h);

  return section(
    <figure className="flex flex-col gap-3">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="text-xl font-bold" aria-live="polite">
          {new Date(start).toLocaleDateString(lang, { weekday: "long", month: "long", day: "numeric" })}
        </p>
        <div className="flex gap-2">
          <Button variant="secondary" onClick={() => setPos(at + 1)} disabled={at >= days.length - 1}>
            {t("day.prev")}
          </Button>
          <Button variant="secondary" onClick={() => setPos(at - 1)} disabled={at === 0}>
            {t("day.next")}
          </Button>
        </div>
      </div>
      <div className="overflow-x-auto" tabIndex={0} role="region" aria-label={t("day.table")}>
        <svg viewBox={`0 0 ${W} 272`} className="h-auto w-full min-w-[38rem]" aria-hidden="true">
          {known
            ? taken.map((d) => {
                const t0 = new Date(d.taken_at).getTime();
                const a = Math.max(lo, t0 + on * H);
                const b = Math.min(hi, t0 + off * H);
                return b > a ? <rect key={d.id} x={x(a)} y={TOP} width={x(b) - x(a)} height={BASE - TOP} fill="var(--color-signal)" fillOpacity="0.42" /> : null;
              })
            : null}
          {hours.map((h) => (
            <g key={h}>
              <line x1={x(h)} x2={x(h)} y1={TOP} y2={BASE + 6} stroke="var(--color-line)" />
              <text x={x(h)} y={BASE + 28} textAnchor="middle" fontSize="16" fill="var(--color-slate)">
                {new Date(h).toLocaleTimeString(lang, { hour: "numeric" })}
              </text>
            </g>
          ))}
          <line x1="0" x2={W} y1={BASE} y2={BASE} stroke="var(--color-ink)" strokeWidth="2" />
          {taken.map((d) => {
            const px = x(new Date(d.taken_at).getTime());
            const right = px > W - 90;
            return (
              <g key={d.id}>
                <line x1={px} x2={px} y1="8" y2={BASE} stroke="var(--color-pen)" strokeWidth="4" />
                <text x={px + (right ? -10 : 10)} y="24" textAnchor={right ? "end" : "start"} fontSize="17" fontWeight="700" fill="var(--color-pen)">
                  {t("day.dose")} {clock(new Date(d.taken_at).getTime(), lang)}
                </text>
              </g>
            );
          })}
          {checks.map((c) => (
            <circle key={c.session_id} cx={x(new Date(c.recorded_at).getTime())} cy={y(c.index)} r="9" fill="var(--color-ink)" stroke="#fff" strokeWidth="3" />
          ))}
        </svg>
      </div>
      <figcaption className="flex flex-wrap gap-x-6 gap-y-1 text-base text-slate">
        <span className="inline-flex items-center gap-2">
          <span aria-hidden="true" className="h-3.5 w-3.5 rounded-full bg-ink" />
          {t("day.check")}, {t("chart.indexAxis").toLowerCase()}
        </span>
        {known ? (
          <span className="inline-flex items-center gap-2">
            <span aria-hidden="true" className="h-3.5 w-6 bg-signal/60" />
            {t("day.window")}
          </span>
        ) : null}
      </figcaption>
      <p className="max-w-[65ch] text-base text-slate">{known ? t("day.note") : t("day.noWindow")}</p>
      <ChartDataTable
        caption={t("day.table")}
        cols={[t("dash.colWhen"), t("dash.colType"), t("chart.colValue")]}
        rows={[
          ...taken.map((d) => ({ at: d.taken_at, row: [clock(new Date(d.taken_at).getTime(), lang), t("day.dose"), "–"] })),
          ...checks.map((c) => ({ at: c.recorded_at, row: [clock(new Date(c.recorded_at).getTime(), lang), t("day.check"), c.index.toFixed(2)] })),
        ]
          .sort((a, b) => a.at.localeCompare(b.at))
          .map((r) => r.row)}
      />
    </figure>,
  );
}
