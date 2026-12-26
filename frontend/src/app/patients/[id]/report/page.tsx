"use client";
import { SYNTHETIC_LABEL } from "@motorprint/core";
import Link from "next/link";
import { useParams } from "next/navigation";
import { useCallback, useEffect, useRef, useState, type KeyboardEvent } from "react";
import { Disclaimer } from "@/components/Disclaimer";
import { SyntheticBadge } from "@/components/SyntheticBadge";
import { Alert, Button, ButtonLink, Card, Spinner } from "@/components/ui";
import { ApiError, fhirUrl, getPatient, getReport, regenerateReport, reportPdfUrl, type Claim, type Patient, type Report } from "@/lib/api";
import { featureLabel } from "@/lib/chartTheme";
import { useI18n } from "@/lib/i18n";
import type { Key } from "@/lib/i18n-strings";

type Load = { state: "loading" } | { state: "error"; msg: string } | { state: "ready"; report: Report; patient: Patient | null };
type Tab = "patient" | "clinician";
const TABS: { id: Tab; label: Key }[] = [
  { id: "patient", label: "report.tabPatient" },
  { id: "clinician", label: "report.tabClinician" },
];

const PART: Record<string, string> = {
  latest: "latest check",
  baseline: "usual level",
  right: "right hand",
  left: "left hand",
  delta: "change",
  trend_delta: "two-week trend",
  mdc: "normal variation",
  n_sessions: "number of checks",
  dose_response: "medication timeline",
  time_to_on_h: "hours until it starts working",
  wearing_off_h: "hours until the effect fades",
  peak_h: "hours to best movement",
};

/** "latest.right.rateHz" -> "latest check, right hand, tapping speed". The raw path is shown beside it. */
function featureName(path: string, t: (k: Key) => string, lang: string) {
  return path
    .split(".")
    .filter((p) => !/^\d+$/.test(p) && p !== "changes")
    .map((p) => {
      const f = featureLabel(p, t);
      if (f !== p) return f.toLowerCase();
      // Path parts other than feature names are only named in English; in other languages show the raw part.
      return (lang === "en" ? PART[p] : undefined) ?? p.replace(/_/g, " ");
    })
    .join(", ");
}

type Regen = { state: "idle" | "busy" | "done" } | { state: "error"; msg: string };

export default function ReportPage() {
  const { t, lang } = useI18n();
  const { id } = useParams<{ id: string }>();
  const [regen, setRegen] = useState<Regen>({ state: "idle" });
  const [load, setLoad] = useState<Load>({ state: "loading" });
  const [tab, setTab] = useState<Tab>("patient");
  const [fhirState, setFhirState] = useState<"idle" | "busy" | "error">("idle");
  const tabRefs = useRef<Record<Tab, HTMLButtonElement | null>>({ patient: null, clinician: null });

  const fetchAll = useCallback(async () => {
    setLoad({ state: "loading" });
    try {
      const [report, patient] = await Promise.all([getReport(id), getPatient(id).catch(() => null)]);
      setLoad({ state: "ready", report, patient });
    } catch (err) {
      setLoad({ state: "error", msg: err instanceof ApiError ? err.message : "" });
    }
  }, [id]);
  useEffect(() => {
    void fetchAll();
  }, [fetchAll]);

  /** POST /report/regenerate: the only route that calls the AI. GET /report always uses the cached or template text. */
  const regenerate = useCallback(async () => {
    setRegen({ state: "busy" });
    try {
      const report = await regenerateReport(id);
      setLoad((l) => (l.state === "ready" ? { ...l, report } : l));
      // Without an AI key the server answers with the template report: say so rather than "rewritten".
      if (!report.generated_by || report.generated_by === "template") setRegen({ state: "error", msg: t("report.regenOff") });
      else setRegen({ state: "done" });
    } catch (err) {
      const e = err instanceof ApiError ? err : null;
      const msg =
        e?.status === 429
          ? e.retryAfter
            ? t("report.regenWait", { n: Math.ceil(e.retryAfter) })
            : t("report.regenBusyServer")
          : e?.status === 404 || e?.status === 501 || e?.status === 503
            ? t("report.regenOff")
            : t("report.regenFail");
      setRegen({ state: "error", msg });
    }
  }, [id, t]);

  const downloadFhir = useCallback(async () => {
    setFhirState("busy");
    try {
      const res = await fetch(fhirUrl(id));
      if (!res.ok) throw new Error(String(res.status));
      const blob = new Blob([JSON.stringify(await res.json(), null, 2)], { type: "application/json" });
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = `motorprint-${id}-fhir.json`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      window.setTimeout(() => URL.revokeObjectURL(url), 1000);
      setFhirState("idle");
    } catch {
      setFhirState("error");
    }
  }, [id]);

  const onTabKey = (e: KeyboardEvent<HTMLButtonElement>) => {
    if (e.key !== "ArrowRight" && e.key !== "ArrowLeft" && e.key !== "Home" && e.key !== "End") return;
    e.preventDefault();
    const i = TABS.findIndex((x) => x.id === tab);
    const n = e.key === "Home" ? 0 : e.key === "End" ? TABS.length - 1 : (i + (e.key === "ArrowRight" ? 1 : -1) + TABS.length) % TABS.length;
    setTab(TABS[n].id);
    tabRefs.current[TABS[n].id]?.focus();
  };

  const report = load.state === "ready" ? load.report : null;
  const synthetic = !!report?.synthetic_label || (load.state === "ready" && !!load.patient?.synthetic);
  const name = load.state === "ready" ? load.patient?.display_name : undefined;
  const claims: Claim[] = report ? report.claims.filter((c) => !c.audience || c.audience === tab) : [];
  const allVerified = report ? report.verified_count === report.total_claims : false;
  const aiWritten = report?.generated_by && report.generated_by !== "template";

  return (
    <div className="flex flex-col gap-8">
      <div className="flex flex-col gap-3 pt-6 sm:pt-10">
        {synthetic ? <SyntheticBadge /> : null}
        <p>
          <Link href={`/patients/${encodeURIComponent(id)}`} className="font-semibold text-pen underline underline-offset-4 hover:text-pen-deep">
            {t("report.back")}
          </Link>
        </p>
        <h1 className="text-4xl font-extrabold sm:text-5xl">
          {t("report.title")}
          {name ? `: ${name.replace(` (${SYNTHETIC_LABEL})`, "")}` : ""}
        </h1>
        <p className="max-w-2xl text-lg text-slate">{t("report.lead")}</p>
      </div>

      {load.state === "loading" ? <Spinner label={t("report.loading")} /> : null}
      {load.state === "error" ? (
        <Alert title={t("report.loadFail")} action={<Button onClick={fetchAll}>{t("common.tryAgain")}</Button>}>
          {load.msg || t("report.loadFailHelp")}
        </Alert>
      ) : null}

      {report ? (
        <>
          <div className="grid gap-4 md:grid-cols-[1fr_auto] md:items-end">
            <div className={`rounded-[var(--radius-control)] border-l-4 px-4 py-3 ${allVerified ? "border-pen bg-wash" : "border-alert bg-alert-soft"}`}>
              <p className="text-xl font-bold" aria-live="polite">
                {t("report.verified", { v: report.verified_count, n: report.total_claims })}
              </p>
              <p className="mt-1 flex flex-wrap items-center gap-2 text-[0.95rem] text-slate">
                <span className="inline-flex items-center rounded-full border border-ink px-3 py-0.5 font-semibold text-ink">
                  {aiWritten ? t("report.byAi", { model: String(report.generated_by) }) : t("report.byTemplate")}
                </span>
                {!allVerified ? <span className="font-semibold text-alert">{t("report.failedMarked")}</span> : null}
              </p>
            </div>
            <div className="flex flex-wrap gap-3">
              <ButtonLink href={reportPdfUrl(id)} target="_blank" rel="noopener" prefetch={false}>
                {t("report.pdf")}
              </ButtonLink>
              <Button variant="secondary" onClick={downloadFhir} disabled={fhirState === "busy"}>
                {fhirState === "busy" ? t("report.preparing") : t("report.fhir")}
              </Button>
              <Button variant="ghost" onClick={regenerate} disabled={regen.state === "busy"}>
                {regen.state === "busy" ? t("report.regenBusy") : t("report.regen")}
              </Button>
            </div>
          </div>
          <div aria-live="polite">
            {regen.state === "done" ? <p className="rounded-[var(--radius-control)] bg-wash px-4 py-3">{t("report.regenDone")}</p> : null}
            {regen.state === "error" ? <p className="rounded-[var(--radius-control)] border-l-4 border-signal bg-signal-soft px-4 py-3">{regen.msg}</p> : null}
          </div>
          {fhirState === "error" ? <Alert title={t("report.fhirFail")}>{t("report.fhirFailHelp")}</Alert> : null}

          <div className="grid items-start gap-6 lg:grid-cols-[1.4fr_1fr]">
            <Card className="flex flex-col gap-4">
              <div role="tablist" aria-label={t("report.tabsLabel")} className="flex flex-wrap gap-2 border-b border-line pb-3">
                {TABS.map((x) => (
                  <button
                    key={x.id}
                    ref={(el) => {
                      tabRefs.current[x.id] = el;
                    }}
                    role="tab"
                    id={`tab-${x.id}`}
                    type="button"
                    aria-selected={tab === x.id}
                    aria-controls={`panel-${x.id}`}
                    tabIndex={tab === x.id ? 0 : -1}
                    onClick={() => setTab(x.id)}
                    onKeyDown={onTabKey}
                    className={`inline-flex min-h-11 items-center rounded-lg px-4 font-semibold ${tab === x.id ? "bg-pen text-white" : "text-slate hover:bg-wash hover:text-ink"}`}
                  >
                    {t(x.label)}
                  </button>
                ))}
              </div>
              {TABS.map((x) => (
                <div key={x.id} role="tabpanel" id={`panel-${x.id}`} aria-labelledby={`tab-${x.id}`} hidden={tab !== x.id} tabIndex={0} className="flex flex-col gap-3">
                  {synthetic && !(x.id === "patient" ? report.summary_patient : report.summary_clinician).startsWith(report.synthetic_label || SYNTHETIC_LABEL) ? (
                    <p lang="en" className="text-sm font-semibold text-ink">
                      {report.synthetic_label || SYNTHETIC_LABEL}
                    </p>
                  ) : null}
                  {lang !== "en" ? <p className="text-sm text-slate">{t("report.inEnglish")}</p> : null}
                  {/* Written and verified by the server in English. */}
                  <p lang="en" className={`max-w-[70ch] ${x.id === "clinician" ? "text-[0.95rem]" : "text-lg"}`}>
                    {x.id === "patient" ? report.summary_patient : report.summary_clinician}
                  </p>
                </div>
              ))}
            </Card>

            <Card labelledBy="claims-title" className="flex flex-col gap-3">
              <h2 id="claims-title" className="text-xl font-bold">
                {t("report.claimsTitle")}
              </h2>
              <p className="text-[0.95rem] text-slate">{tab === "patient" ? t("report.claimsLeadPatient") : t("report.claimsLeadClinician")}</p>
              <ul className="flex flex-col divide-y divide-line">
                {claims.map((c, i) => (
                  <li key={i} className="flex gap-3 py-3">
                    <span aria-hidden="true" className={`mt-0.5 inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-full ${c.verified ? "bg-pen text-white" : "bg-alert text-white"}`}>
                      {c.verified ? (
                        <svg viewBox="0 0 12 12" className="h-3.5 w-3.5">
                          <path d="M2 6.5 5 9l5-6" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
                        </svg>
                      ) : (
                        "!"
                      )}
                    </span>
                    <div className="flex flex-col gap-1">
                      <p>
                        <span className="sr-only">{c.verified ? t("report.verifiedSr") : t("report.notVerifiedSr")}</span>
                        <span lang="en">{c.text}</span>
                      </p>
                      <p className="text-sm text-slate">
                        {t("report.checkedAgainst")} {featureName(c.feature, t, lang)} <code className="font-mono text-xs">({c.feature})</code>
                        {c.value != null && c.value !== "" ? (
                          <>
                            {" "}
                            = <span className="font-mono text-ink">{typeof c.value === "number" ? Number(c.value.toFixed(4)) : typeof c.value === "boolean" ? (c.value ? t("report.yes") : t("report.no")) : String(c.value)}</span>
                          </>
                        ) : null}
                        {!c.verified && c.reason ? (
                          <span lang="en" className="block font-semibold text-alert">
                            {c.reason}
                          </span>
                        ) : null}
                      </p>
                    </div>
                  </li>
                ))}
                {claims.length === 0 ? <li className="py-3 text-slate">{t("report.noClaims")}</li> : null}
              </ul>
            </Card>
          </div>
        </>
      ) : null}

      <Disclaimer text={report?.disclaimer} />
    </div>
  );
}
