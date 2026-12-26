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
import { CompareChecks } from "@/components/dashboard/CompareChecks";
import { DayTimeline } from "@/components/dashboard/DayTimeline";
import { PrintWall } from "@/components/dashboard/PrintWall";
import { Glance } from "@/components/dashboard/Glance";
import { Alert, Button, ButtonLink, Section, Spinner } from "@/components/ui";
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
import { useI18n } from "@/lib/i18n";
import type { Key } from "@/lib/i18n-strings";
import { SYNTHETIC_LABEL, type TapFeatures } from "@motorprint/core";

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

const HAND_NAME: Record<HandKey, Key> = { left: "common.left", right: "common.right", any: "common.handNotRecorded" };

export default function PatientPage() {
  const { t } = useI18n();
  // Patient ids are opaque strings: used as-is, never parsed.
  const { id } = useParams<{ id: string }>();
  const [load, setLoad] = useState<Load>({ state: "loading" });
  const [summary, setSummary] = useState<Part<Summary>>({ state: "loading" });
  const [showAll, setShowAll] = useState(false);
  const [doseVersion, setDoseVersion] = useState(0); // bumped when a dose is logged, so the day view reloads
  const [dr, setDr] = useState<Part<DoseResponse>>({ state: "loading" });

  const fetchAnalytics = useCallback(async () => {
    const [s, d] = await Promise.allSettled([getSummary(id), getDoseResponse(id)]);
    setSummary(s.status === "fulfilled" ? { state: "ready", data: s.value } : { state: "error", msg: errMsg(s.reason, "") });
    setDr(d.status === "fulfilled" ? { state: "ready", data: d.value } : { state: "error", msg: errMsg(d.reason, "") });
  }, [id]);

  const fetchAll = useCallback(async () => {
    setLoad({ state: "loading" });
    try {
      const [patient, sessions] = await Promise.all([getPatient(id).catch(() => null), listSessions(id)]);
      setLoad({ state: "ready", patient, sessions: Array.isArray(sessions) ? sessions : [] });
    } catch (err) {
      setLoad({ state: "error", msg: err instanceof ApiError ? err.message : "" });
    }
  }, [id]);

  useEffect(() => {
    void fetchAll();
    void fetchAnalytics();
  }, [fetchAll, fetchAnalytics]);

  const onLogged = useCallback(() => {
    setDoseVersion((v) => v + 1);
    void fetchAnalytics();
  }, [fetchAnalytics]);

  const rows = useMemo(() => (load.state === "ready" ? toRows(load.sessions) : []), [load]);
  const rateTrend = trendOf(rows, (f) => f.rateHz, 2);
  const ampTrend = trendOf(rows, (f) => f.meanAmplitude, 3);
  const extraTrend = trendOf(rows, (f) => f.extraneousMotion, 3);
  const isHD = load.state === "ready" && load.patient?.condition === "HD";
  const empty = load.state === "ready" && load.sessions.length === 0;

  const synthetic = load.state === "ready" && (!!load.patient?.synthetic || load.sessions.some((s) => s.synthetic));
  const name = load.state === "ready" ? load.patient?.display_name : undefined;
  const excluded = summary.state === "ready" ? (summary.data.excluded_quality?.sessions || summary.data.excluded_quality?.analyses || 0) : 0;

  return (
    <div className="flex flex-col gap-12">
      <div className="bleed on-panel flex flex-col gap-6 bg-panel py-8 text-white sm:py-10">
        <div className="grid items-end gap-x-10 gap-y-5 lg:grid-cols-[1fr_auto]">
          <div className="flex flex-col gap-2">
            {synthetic ? <SyntheticBadge /> : null}
            <h1 className="text-6xl font-normal sm:text-8xl">{name ? name.replace(` (${SYNTHETIC_LABEL})`, "") : t("dash.title")}</h1>
            <p className="max-w-2xl text-lg">{synthetic ? t("dash.syntheticBanner") : t("dash.lead")}</p>
          </div>
          <div className="flex flex-wrap gap-3">
            <ButtonLink href={`/patients/${encodeURIComponent(id)}/report`} variant="signal">
              {t("dash.openReport")}
            </ButtonLink>
            <ButtonLink href="/exam" variant="outline">
              {t("dash.startFull")}
            </ButtonLink>
          </div>
        </div>
        {load.state === "ready" && !empty ? (
          <Glance
            summary={summary.state === "ready" ? summary.data : null}
            dr={dr.state === "ready" ? dr.data : null}
            checks={load.sessions.length}
          />
        ) : null}
      </div>

      {load.state === "loading" ? <Spinner label={t("dash.loading")} /> : null}

      {load.state === "error" ? (
        <Alert title={t("dash.loadFail")} action={<Button onClick={fetchAll}>{t("common.tryAgain")}</Button>}>
          {load.msg || t("dash.loadFailHelp")}
        </Alert>
      ) : null}

      {empty ? (
        <section className="flex flex-col items-start gap-4">
          <h2 className="text-xl font-normal">{t("dash.empty")}</h2>
          <p className="text-slate">{t("dash.emptyHelp")}</p>
          <ButtonLink href="/test">{t("dash.startTap")}</ButtonLink>
        </section>
      ) : null}

      {load.state === "ready" && !empty && summary.state === "ready" ? <PrintWall sessions={load.sessions} summary={summary.data} /> : null}

      {load.state === "ready" && !empty ? (
        <Section id="index-title" title={t("dash.indexTitle")} lead={t("dash.indexLead")}>
          {summary.state === "loading" ? <Spinner label={t("dash.summaryLoading")} /> : null}
          {summary.state === "error" ? (
            <Alert title={t("dash.summaryFail")} action={<Button onClick={fetchAnalytics}>{t("common.tryAgain")}</Button>}>
              {summary.msg}
            </Alert>
          ) : null}
          {summary.state === "ready" ? (
            <>
              <IndexChart
                series={summary.data.index_series ?? []}
                mdc={summary.data.index_mdc}
                windowH={
                  summary.data.dose_matching?.method === "on_window" && Array.isArray(summary.data.dose_matching.window_h)
                    ? [summary.data.dose_matching.window_h[0], summary.data.dose_matching.window_h[1]]
                    : null
                }
              />
              {excluded > 0 ? (
                <p className="rounded-[var(--radius-control)] border-l-4 border-signal bg-signal-soft px-4 py-3">
                  {excluded === 1 ? t("dash.excluded1") : t("dash.excluded", { n: excluded })}
                </p>
              ) : null}
              <h3 className="text-2xl font-extrabold">{t("dash.whatChanged")}</h3>
              {summary.data.changes?.length ? (
                <ChangesTable changes={summary.data.changes} doseMatching={summary.data.dose_matching} />
              ) : (
                <p className="text-slate">{t("dash.needMore")}</p>
              )}
            </>
          ) : null}
        </Section>
      ) : null}

      {load.state === "ready" && !empty ? (
        <DayTimeline
          patientId={id}
          series={summary.state === "ready" ? (summary.data.index_series ?? []) : []}
          dr={dr.state === "ready" ? dr.data : null}
          version={doseVersion}
        />
      ) : null}

      {load.state === "ready" && !empty ? (
        <Section id="dr-title" title={t("dash.drTitle")}>
          {dr.state === "loading" ? <Spinner label={t("dash.drLoading")} /> : null}
          {dr.state === "error" ? (
            <Alert title={t("dash.drFail")} action={<Button onClick={fetchAnalytics}>{t("common.tryAgain")}</Button>}>
              {dr.msg}
            </Alert>
          ) : null}
          {dr.state === "ready" && dr.data.points.length >= 3 ? <DoseResponseChart dr={dr.data} /> : null}
          {dr.state === "ready" && dr.data.points.length < 3 ? (
            <p className="text-slate">{t("dash.drEmpty")}</p>
          ) : null}
        </Section>
      ) : null}

      {load.state === "ready" && !empty ? <CompareChecks sessions={load.sessions} summary={summary.state === "ready" ? summary.data : null} /> : null}

      {/* The synthetic demo patient is read-only on the server (403), so no logging form there. */}
      {load.state === "ready" ? <DoseLog patientId={id} onLogged={onLogged} readOnly={synthetic} /> : null}

      {isHD && extraTrend.length ? (
        <Section id="hd-title" title={t("dash.hdTitle")} lead={t("dash.hdLead")}>
          <TrendChart data={extraTrend} title={t("dash.hdChart")} unit={t("dash.hdUnit")} />
        </Section>
      ) : null}

      {load.state === "ready" && !empty ? (
        <>
          <Section id="trend-title" title={t("dash.trendTitle")} lead={t("dash.lead")}>
            {rateTrend.length ? (
              <div className="grid gap-6 lg:grid-cols-2">
                <TrendChart data={rateTrend} title={t("dash.rateChart")} unit={t("dash.rateUnit")} />
                <TrendChart data={ampTrend} title={t("dash.ampChart")} unit={t("dash.ampUnit")} />
              </div>
            ) : (
              <p className="text-slate">{t("dash.noTrend")}</p>
            )}
          </Section>

          <Section id="list-title" title={t("dash.listTitle")}>
            <div
              className="overflow-x-auto rounded-[var(--radius-panel)] border border-line bg-card"
              tabIndex={0}
              role="region"
              aria-label={t("common.scrollTable", { name: t("dash.listCaption") })}
            >
              <table className="w-full min-w-[36rem] text-left">
                <caption className="sr-only">
                  {t("dash.listCaption")}
                  {synthetic ? ". Synthetic demo data" : ""}
                </caption>
                <thead className="border-b border-line text-[0.95rem] text-slate">
                  <tr>
                    <th scope="col" className="px-4 py-3 font-semibold">{t("dash.colWhen")}</th>
                    <th scope="col" className="px-4 py-3 font-semibold">{t("dash.colType")}</th>
                    <th scope="col" className="px-4 py-3 font-semibold">{t("dash.colHand")}</th>
                    <th scope="col" className="px-4 py-3 text-right font-semibold">{t("dash.colTaps")}</th>
                    <th scope="col" className="px-4 py-3 text-right font-semibold">{t("dash.colRate")}</th>
                    <th scope="col" className="px-4 py-3 text-right font-semibold">{t("dash.colRhythm")}</th>
                    <th scope="col" className="px-4 py-3 text-right font-semibold">{t("dash.colSize")}</th>
                  </tr>
                </thead>
                <tbody className="font-mono">
                  {[...rows].reverse().slice(0, showAll ? undefined : 12).map((r) => (
                    <tr key={r.key} className="border-b border-line last:border-0">
                      <td className="px-4 py-3 font-sans">{fmt.dateTime(r.s.recorded_at)}</td>
                      <td className="px-4 py-3 font-sans">{r.s.kind === "quick" ? t("dash.kindQuick") : r.s.kind === "retest" ? t("dash.kindRetest") : t("dash.kindFull")}</td>
                      <td className="px-4 py-3 font-sans">{t(HAND_NAME[r.hand])}</td>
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
                {showAll ? t("dash.showNewest") : t("dash.showAll", { n: rows.length })}
              </Button>
            ) : null}
          </Section>
        </>
      ) : null}

      <Disclaimer text={summary.state === "ready" ? summary.data.disclaimer : undefined} />
    </div>
  );
}
