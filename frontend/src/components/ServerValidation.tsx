"use client";
import { QUALITY } from "@motorprint/core";
import { useCallback, useEffect, useState } from "react";
import { SyntheticBadge } from "@/components/SyntheticBadge";
import { Alert, Button, Card, Spinner, Stat } from "@/components/ui";
import { ApiError, getValidation, type Validation } from "@/lib/api";
import { FEATURE } from "@/lib/chartTheme";

/** Validation results stored on the server: the full synthetic sweep by frame rate, slow-motion check, test-retest. */
export function ServerValidation() {
  const [v, setV] = useState<{ state: "loading" } | { state: "error"; msg: string } | { state: "ready"; data: Validation }>({ state: "loading" });
  const load = useCallback(async () => {
    setV({ state: "loading" });
    try {
      setV({ state: "ready", data: await getValidation() });
    } catch (e) {
      setV({ state: "error", msg: e instanceof ApiError ? e.message : "The validation results didn't load." });
    }
  }, []);
  useEffect(() => {
    void load();
  }, [load]);

  if (v.state === "loading") return <Spinner label="Loading the stored validation results…" />;
  if (v.state === "error")
    return (
      <Alert title="The stored validation results didn't load." action={<Button onClick={load}>Try again</Button>}>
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
            Accuracy by camera frame rate
          </h2>
          <SyntheticBadge />
        </div>
        <p className="max-w-2xl text-slate">
          The full sweep of {b?.n ?? "–"} synthetic recordings, counted by the same code. At 15 frames a second the camera takes too few pictures per
          tap, so fast tapping is undercounted. That is why MotorPrint asks for at least {QUALITY.minFps} frames a second and warns you when the camera
          is slower.
        </p>
        {byFps.length ? (
          <dl className="grid grid-cols-1 gap-4 sm:grid-cols-3">
            {byFps.map(([fps, s]) => (
              <Stat
                key={fps}
                label={`${fps} frames a second${Number(fps) < QUALITY.minFps ? " (not allowed)" : ""}`}
                value={`${s.mae.toFixed(2)} taps`}
                note={`average error over ${s.n} runs; largest ${s.max_abs_err}`}
              />
            ))}
          </dl>
        ) : (
          <p className="text-slate">No frame-rate breakdown stored yet.</p>
        )}
      </Card>

      <div className="grid gap-4 md:grid-cols-2">
        <Card labelledBy="slowmo-title" className="flex flex-col gap-2">
          <h2 id="slowmo-title" className="text-xl font-bold">Compared with slow-motion video</h2>
          {slow?.status === "done" ? (
            <p>Live counts were checked against taps counted by hand from 240 frames-a-second recordings.</p>
          ) : (
            <p className="text-slate">Not done yet. Live counts will be checked against taps counted by hand from slow-motion recordings.</p>
          )}
          {slow?.note ? <p className="text-sm text-slate">{String(slow.note)}</p> : null}
        </Card>
        <Card labelledBy="retest-title" className="flex flex-col gap-2">
          <h2 id="retest-title" className="text-xl font-bold">Same person, tested twice</h2>
          {rtRows.length ? (
            <div className="overflow-x-auto">
              <table className="w-full text-left">
                <caption className="sr-only">Test-retest reliability for each measurement</caption>
                <thead className="border-b border-line text-[0.95rem] text-slate">
                  <tr>
                    <th scope="col" className="py-2 pr-3 font-semibold">Measurement</th>
                    <th scope="col" className="py-2 pr-3 text-right font-semibold">Agreement (ICC)</th>
                    <th scope="col" className="py-2 pr-3 text-right font-semibold">SEM</th>
                    <th scope="col" className="py-2 text-right font-semibold">Smallest real change</th>
                  </tr>
                </thead>
                <tbody className="font-mono">
                  {rtRows.map(([f, r]) => (
                    <tr key={f} className="border-b border-line last:border-0">
                      <th scope="row" className="py-2 pr-3 font-sans font-normal">{FEATURE[f]?.name ?? f}</th>
                      <td className="py-2 pr-3 text-right">{r.icc != null ? r.icc.toFixed(2) : "–"}</td>
                      <td className="py-2 pr-3 text-right">{r.sem != null ? r.sem.toFixed(3) : "–"}</td>
                      <td className="py-2 text-right">{r.mdc != null ? r.mdc.toFixed(3) : r.mdc95 != null ? r.mdc95.toFixed(3) : "–"}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : (
            <p className="text-slate">
              Not enough repeat checks yet. Until then, change flags use a conservative placeholder for normal day-to-day variation.
            </p>
          )}
          {rt?.note ? <p className="text-sm text-slate">{rt.note}</p> : null}
        </Card>
      </div>
    </div>
  );
}
