"use client";
import { QUALITY } from "@motorprint/core";
import { useCallback, useEffect, useState } from "react";
import { SyntheticBadge } from "@/components/SyntheticBadge";
import { Alert, Button, Card, Spinner, Stat } from "@/components/ui";
import { ApiError, getValidation, type Validation } from "@/lib/api";
import { featureLabel } from "@/lib/chartTheme";
import { useI18n } from "@/lib/i18n";

/** Validation results stored on the server: the full synthetic sweep by frame rate, slow-motion check, test-retest. */
export function ServerValidation() {
  const { t } = useI18n();
  const [v, setV] = useState<{ state: "loading" } | { state: "error"; msg: string } | { state: "ready"; data: Validation }>({ state: "loading" });
  const load = useCallback(async () => {
    setV({ state: "loading" });
    try {
      setV({ state: "ready", data: await getValidation() });
    } catch (e) {
      setV({ state: "error", msg: e instanceof ApiError ? e.message : "" });
    }
  }, []);
  useEffect(() => {
    void load();
  }, [load]);

  if (v.state === "loading") return <Spinner label={t("val.loading")} />;
  if (v.state === "error")
    return (
      <Alert title={t("val.loadFail")} action={<Button onClick={load}>{t("common.tryAgain")}</Button>}>
        {v.msg}
      </Alert>
    );

  const b = v.data.benchmark;
  const byFps = Object.entries(b?.by_fps ?? {}).sort((x, y) => Number(x[0]) - Number(y[0]));
  const slow = v.data.slowmo;
  const rt = v.data.test_retest;
  const rtRows = Object.entries(rt?.features ?? {});

  return (
    <div className="flex flex-col gap-6">
      <Card labelledBy="fps-title" className="flex flex-col gap-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h2 id="fps-title" className="text-xl font-bold">
            {t("val.fpsTitle")}
          </h2>
          <SyntheticBadge />
        </div>
        <p className="max-w-2xl text-slate">{t("val.fpsLead", { n: b?.n ?? "–", min: QUALITY.minFps })}</p>
        {byFps.length ? (
          <dl className="grid grid-cols-1 gap-4 sm:grid-cols-3">
            {byFps.map(([fps, s]) => (
              <Stat
                key={fps}
                label={`${t("val.fpsLabel", { fps })}${Number(fps) < QUALITY.minFps ? ` ${t("val.notAllowed")}` : ""}`}
                value={t("val.taps", { n: s.mae.toFixed(2) })}
                note={t("val.fpsNote", { n: s.n, max: s.max_abs_err })}
              />
            ))}
          </dl>
        ) : (
          <p className="text-slate">{t("val.noFps")}</p>
        )}
      </Card>

      <div className="grid gap-4 md:grid-cols-2">
        <Card labelledBy="slowmo-title" className="flex flex-col gap-2">
          <h2 id="slowmo-title" className="text-xl font-bold">
            {t("val.slowTitle")}
          </h2>
          {slow?.status === "done" ? <p>{t("val.slowDone")}</p> : <p className="text-slate">{t("val.slowNotYet")}</p>}
          {slow?.note ? (
            <p lang="en" className="text-sm text-slate">
              {String(slow.note)}
            </p>
          ) : null}
        </Card>
        <Card labelledBy="retest-title" className="flex flex-col gap-2">
          <h2 id="retest-title" className="text-xl font-bold">
            {t("val.retestTitle")}
          </h2>
          {rtRows.length ? (
            <div className="overflow-x-auto" tabIndex={0} role="region" aria-label={t("common.scrollTable", { name: t("val.retestCaption") })}>
              <table className="w-full text-left">
                <caption className="sr-only">{t("val.retestCaption")}</caption>
                <thead className="border-b border-line text-[0.95rem] text-slate">
                  <tr>
                    <th scope="col" className="py-2 pr-3 font-semibold">{t("chg.colMeasure")}</th>
                    <th scope="col" className="py-2 pr-3 text-right font-semibold">{t("val.colIcc")}</th>
                    <th scope="col" className="py-2 pr-3 text-right font-semibold">{t("val.colSem")}</th>
                    <th scope="col" className="py-2 text-right font-semibold">{t("val.colMdc")}</th>
                  </tr>
                </thead>
                <tbody className="font-mono">
                  {rtRows.map(([f, r]) => (
                    <tr key={f} className="border-b border-line last:border-0">
                      <th scope="row" className="py-2 pr-3 font-sans font-normal">{featureLabel(f, t)}</th>
                      <td className="py-2 pr-3 text-right">{r.icc != null ? r.icc.toFixed(2) : "–"}</td>
                      <td className="py-2 pr-3 text-right">{r.sem != null ? r.sem.toFixed(3) : "–"}</td>
                      <td className="py-2 text-right">{r.mdc != null ? r.mdc.toFixed(3) : r.mdc95 != null ? r.mdc95.toFixed(3) : "–"}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : (
            <p className="text-slate">{t("val.retestNone")}</p>
          )}
          {rt?.note ? (
            <p lang="en" className="text-sm text-slate">
              {rt.note}
            </p>
          ) : null}
        </Card>
      </div>
    </div>
  );
}
