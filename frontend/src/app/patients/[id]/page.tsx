"use client";
import { useParams } from "next/navigation";
import { useCallback, useEffect, useMemo, useState } from "react";
import { Disclaimer } from "@/components/Disclaimer";
import { SyntheticBadge } from "@/components/SyntheticBadge";
import { TrendChart, type TrendPoint } from "@/components/TrendChart";
import { ChangesTable } from "@/components/dashboard/ChangesTable";
import { DoseLog } from "@/components/dashboard/DoseLog";
import { DoseResponseChart } from "@/components/dashboard/DoseResponseChart";
import { IndexChart } from "@/components/dashboard/IndexChart";
import { Alert, Button, ButtonLink, Card, Spinner } from "@/components/ui";
import {
  ApiError,
  getDoseResponse,
  getPatient,
  getSummary,
  listSessions,
  type DoseResponse,
  type Patient,
  type Session,
  type Summary,
} from "@/lib/api";
import { fmt, tapFeatures } from "@/lib/format";
import type { TapFeatures } from "@motorprint/core";

type Part<T> = { state: "loading" } | { state: "error"; msg: string } | { state: "ready"; data: T };
const errMsg = (e: unknown, fallback: string) => (e instanceof ApiError ? e.message : fallback);

type Load = { state: "loading" } | { state: "error"; msg: string } | { state: "ready"; patient: Patient | null; sessions: Session[] };

type HandKey = "left" | "right" | "any";
type Row = { key: string; s: Session; hand: HandKey; f: TapFeatures };

/** One row per tap analysis: sessions hold one analysis per tested hand. */
function toRows(sessions: Session[]): Row[] {
  const rows: Row[] = [];
  for (const s of sessions) {
    (s.analyses ?? []).forEach((a, i) => {
      const f = a.task === "tap" || !a.task ? tapFeatures(a) : null;
      if (f) rows.push({ key: `${s.id}-${i}`, s, hand: a.hand ?? "any", f });
    });
  }
  return rows.sort((a, b) => new Date(a.s.recorded_at).getTime() - new Date(b.s.recorded_at).getTime());
}

function trendOf(rows: Row[], pick: (f: TapFeatures) => number, digits: number): TrendPoint[] {
  return rows
    .filter((r) => Number.isFinite(pick(r.f)))
    .map((r) => ({ t: new Date(r.s.recorded_at).getTime(), [r.hand]: Number(pick(r.f).toFixed(digits)) }));
}

const HAND_NAME: Record<HandKey, string> = { left: "Left", right: "Right", any: "Not recorded" };

export default function PatientPage() {
  const { id } = useParams<{ id: string }>();
  const [load, setLoad] = useState<Load>({ state: "loading" });
  const [summary, setSummary] = useState<Part<Summary>>({ state: "loading" });
  const [showAll, setShowAll] = useState(false);
  const [dr, setDr] = useState<Part<DoseResponse>>({ state: "loading" });

  const fetchAnalytics = useCallback(async () => {
    const [s, d] = await Promise.allSettled([getSummary(id), getDoseResponse(id)]);
    setSummary(s.status === "fulfilled" ? { state: "ready", data: s.value } : { state: "error", msg: errMsg(s.reason, "The summary didn't load.") });
    setDr(d.status === "fulfilled" ? { state: "ready", data: d.value } : { state: "error", msg: errMsg(d.reason, "The medication timeline didn't load.") });
  }, [id]);

  const fetchAll = useCallback(async () => {
    setLoad({ state: "loading" });
    try {
      const [patient, sessions] = await Promise.all([getPatient(id).catch(() => null), listSessions(id)]);
      setLoad({ state: "ready", patient, sessions: Array.isArray(sessions) ? sessions : [] });
    } catch (err) {
      setLoad({ state: "error", msg: err instanceof ApiError ? err.message : "The record couldn't be loaded." });
    }
  }, [id]);

  useEffect(() => {
    void fetchAll();
    void fetchAnalytics();
  }, [fetchAll, fetchAnalytics]);

  const rows = useMemo(() => (load.state === "ready" ? toRows(load.sessions) : []), [load]);
  const rateTrend = trendOf(rows, (f) => f.rateHz, 2);
  const ampTrend = trendOf(rows, (f) => f.meanAmplitude, 3);
  const extraTrend = trendOf(rows, (f) => f.extraneousMotion, 3);
  const isHD = load.state === "ready" && load.patient?.condition === "HD";
  const empty = load.state === "ready" && load.sessions.length === 0;

  const synthetic = load.state === "ready" && (!!load.patient?.synthetic || load.sessions.some((s) => s.synthetic));
  const name = load.state === "ready" ? load.patient?.display_name : undefined;

  return (
    <div className="flex flex-col gap-6 pt-4">
      <div className="flex flex-col gap-3">
        {synthetic ? <SyntheticBadge /> : null}
        <h1 className="text-3xl font-extrabold sm:text-4xl">{name ? name : "Movement record"}</h1>
        <p className="max-w-2xl text-lg text-slate">Each point is one check. Look for steady change over weeks rather than single days.</p>
        {synthetic ? (
          <p className="max-w-2xl rounded-[var(--radius-control)] border-l-4 border-signal bg-signal-soft px-4 py-3 font-semibold">
            Synthetic demo data: a made-up person. No number on this page comes from a real patient.
          </p>
        ) : null}
        <div className="flex flex-wrap gap-3">
          <ButtonLink href={`/patients/${encodeURIComponent(id)}/report`}>Open the clinician report</ButtonLink>
          <ButtonLink href="/exam" variant="secondary">
            Start a full check
          </ButtonLink>
        </div>
      </div>

      {load.state === "loading" ? <Spinner label="Loading the record…" /> : null}

      {load.state === "error" ? (
        <Alert title="The record didn't load." action={<Button onClick={fetchAll}>Try again</Button>}>
          {load.msg}
        </Alert>
      ) : null}

      {empty ? (
        <section className="flex flex-col items-start gap-4 rounded-[var(--radius-panel)] border border-dashed border-line bg-card p-6">
          <h2 className="text-xl font-bold">No checks saved yet</h2>
          <p className="text-slate">Do a tapping test and select Save to my record. It will appear here.</p>
          <ButtonLink href="/test">Start the tapping test</ButtonLink>
        </section>
      ) : null}

      {load.state === "ready" && !empty ? (
        <Card labelledBy="index-title" className="flex flex-col gap-4">
          <div className="flex flex-col gap-1">
            <h2 id="index-title" className="text-xl font-bold">
              Overall movement compared with your usual
            </h2>
            <p className="text-slate">
              One number from tapping speed, size and rhythm. 0 is your usual level; higher is better movement. Checks right after a dose and late
              after a dose often sit apart, so look at the flags below as well.
            </p>
          </div>
          {summary.state === "loading" ? <Spinner label="Loading the summary…" /> : null}
          {summary.state === "error" ? (
            <Alert title="The summary didn't load." action={<Button onClick={fetchAnalytics}>Try again</Button>}>
              {summary.msg}
            </Alert>
          ) : null}
          {summary.state === "ready" ? (
            <>
              <IndexChart series={summary.data.index_series ?? []} mdc={summary.data.index_mdc} />
              <h3 className="text-lg font-bold">What changed</h3>
              {summary.data.changes?.length ? (
                <ChangesTable changes={summary.data.changes} doseMatching={summary.data.dose_matching} />
              ) : (
                <p className="text-slate">A few more full checks are needed before changes can be measured.</p>
              )}
            </>
          ) : null}
        </Card>
      ) : null}

      {load.state === "ready" && !empty ? (
        <Card labelledBy="dr-title" className="flex flex-col gap-4">
          <h2 id="dr-title" className="text-xl font-bold">
            Movement through the day after medication
          </h2>
          {dr.state === "loading" ? <Spinner label="Loading the medication timeline…" /> : null}
          {dr.state === "error" ? (
            <Alert title="The medication timeline didn't load." action={<Button onClick={fetchAnalytics}>Try again</Button>}>
              {dr.msg}
            </Alert>
          ) : null}
          {dr.state === "ready" && dr.data.points.length >= 3 ? <DoseResponseChart dr={dr.data} /> : null}
          {dr.state === "ready" && dr.data.points.length < 3 ? (
            <p className="text-slate">Log your medication times below and do quick checks at different times after a dose. This chart fills in as you go.</p>
          ) : null}
        </Card>
      ) : null}

      {load.state === "ready" ? <DoseLog patientId={id} onLogged={fetchAnalytics} /> : null}

      {isHD && extraTrend.length ? (
        <Card labelledBy="hd-title" className="flex flex-col gap-3">
          <h2 id="hd-title" className="text-xl font-bold">
            Extra hand movement during tapping
          </h2>
          <p className="max-w-2xl text-slate">
            How much the wrist moves while the fingers tap, compared with hand size. In Huntington&apos;s, unplanned movements can show up here. Higher
            means more extra movement.
          </p>
          <TrendChart data={extraTrend} title="Extra hand movement" unit="× hand size" />
        </Card>
      ) : null}

      {load.state === "ready" && !empty ? (
        <>
          <section aria-labelledby="trend-title" className="flex flex-col gap-3 rounded-[var(--radius-panel)] border border-line bg-card p-5 sm:p-7">
            <h2 id="trend-title" className="text-xl font-bold">
              Tapping speed and size over time
            </h2>
            {rateTrend.length ? (
              <div className="grid gap-6 lg:grid-cols-2">
                <TrendChart data={rateTrend} title="Taps per second" unit="taps/s" />
                <TrendChart data={ampTrend} title="Average tap size, relative to hand size" unit="size" />
              </div>
            ) : (
              <p className="text-slate">These checks have no tapping results to chart.</p>
            )}
          </section>

          <section aria-labelledby="list-title" className="flex flex-col gap-3">
            <h2 id="list-title" className="text-xl font-bold">
              Checks, newest first
            </h2>
            <div className="overflow-x-auto rounded-[var(--radius-panel)] border border-line bg-card">
              <table className="w-full min-w-[36rem] text-left">
                <caption className="sr-only">Saved checks with tapping measurements{synthetic ? ". Synthetic demo data" : ""}</caption>
                <thead className="border-b border-line text-[0.95rem] text-slate">
                  <tr>
                    <th scope="col" className="px-4 py-3 font-semibold">When</th>
                    <th scope="col" className="px-4 py-3 font-semibold">Type</th>
                    <th scope="col" className="px-4 py-3 font-semibold">Hand</th>
                    <th scope="col" className="px-4 py-3 text-right font-semibold">Taps</th>
                    <th scope="col" className="px-4 py-3 text-right font-semibold">Taps per second</th>
                    <th scope="col" className="px-4 py-3 text-right font-semibold">Rhythm variation</th>
                    <th scope="col" className="px-4 py-3 text-right font-semibold">Size change per tap</th>
                  </tr>
                </thead>
                <tbody className="font-mono">
                  {[...rows].reverse().slice(0, showAll ? undefined : 12).map((r) => (
                    <tr key={r.key} className="border-b border-line last:border-0">
                      <td className="px-4 py-3 font-sans">{fmt.dateTime(r.s.recorded_at)}</td>
                      <td className="px-4 py-3 font-sans">{r.s.kind === "quick" ? "Quick check" : r.s.kind === "retest" ? "Repeat check" : "Full check"}</td>
                      <td className="px-4 py-3 font-sans">{HAND_NAME[r.hand]}</td>
                      <td className="px-4 py-3 text-right">{r.f.tapCount}</td>
                      <td className="px-4 py-3 text-right">{fmt.num(r.f.rateHz)}</td>
                      <td className="px-4 py-3 text-right">{fmt.pct(r.f.itiCV)}</td>
                      <td className="px-4 py-3 text-right">{fmt.signedPct(r.f.decrementSlopePct)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            {rows.length > 12 ? (
              <Button variant="secondary" className="self-start" aria-expanded={showAll} onClick={() => setShowAll((v) => !v)}>
                {showAll ? "Show the newest 12" : `Show all ${rows.length} checks`}
              </Button>
            ) : null}
          </section>
        </>
      ) : null}

      <Disclaimer text={summary.state === "ready" ? summary.data.disclaimer : undefined} />
    </div>
  );
}
