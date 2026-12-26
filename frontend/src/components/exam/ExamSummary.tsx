"use client";
import type { Analysis, TapFeatures, TremorFeatures, VoiceAnalysis } from "@motorprint/core";
import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { Disclaimer } from "@/components/Disclaimer";
import { Alert, Button, Card } from "@/components/ui";
import { addDose, type saveExam } from "@/lib/api";
import type { Step } from "@/lib/exam/steps";
import { DoseQuestion, doseTakenAt } from "./AfterTest";
import { fmt, isTap } from "@/lib/format";
import { useI18n } from "@/lib/i18n";

type SaveResult = Awaited<ReturnType<typeof saveExam>>;

export function ExamSummary({
  steps,
  results,
  voice,
  onSave,
  onRestart,
  errorText,
}: {
  steps: Step[];
  results: Record<string, Analysis | "skipped">;
  voice: VoiceAnalysis | null;
  onSave: () => Promise<SaveResult>;
  onRestart: () => void;
  errorText: (e: unknown) => string;
}) {
  const { t } = useI18n();
  const headingRef = useRef<HTMLHeadingElement>(null);
  const [save, setSave] = useState<{ state: "idle" | "saving" | "saved" | "queued" | "error"; msg?: string; patientId?: string | null }>({
    state: "idle",
  });
  const [dose, setDose] = useState<number | null>(null);
  const [doseFailed, setDoseFailed] = useState(false);
  useEffect(() => headingRef.current?.focus(), []);

  const measured = steps.filter((s) => s.kind === "hand" && results[s.key] && results[s.key] !== "skipped").length;
  const nothing = measured === 0 && !voice;

  async function doSave() {
    setSave({ state: "saving" });
    try {
      const r = await onSave();
      // The medicine time needs the server; an exam queued offline says so below.
      if (dose != null) setDoseFailed(r.status !== "saved" || !(await addDose(r.patientId, doseTakenAt(dose)).then(() => true, () => false)));
      setSave({ state: r.status, patientId: r.patientId });
    } catch (e) {
      setSave({ state: "error", msg: errorText(e) });
    }
  }

  return (
    <div className="flex flex-col gap-6">
      <Card labelledBy="summary-title" className="flex flex-col gap-4">
        <h2 id="summary-title" ref={headingRef} tabIndex={-1} className="text-2xl font-normal">
          {t("summary.title")}
        </h2>
        <div className="overflow-x-auto" tabIndex={0} role="region" aria-label={t("common.scrollTable", { name: t("summary.caption") })}>
          <table className="w-full min-w-[34rem] text-left">
            <caption className="sr-only">{t("summary.caption")}</caption>
            <thead className="border-b border-line text-[0.95rem] text-slate">
              <tr>
                <th scope="col" className="py-2 pr-3 font-semibold">{t("summary.colMovement")}</th>
                <th scope="col" className="py-2 pr-3 font-semibold">{t("summary.colHand")}</th>
                <th scope="col" className="py-2 pr-3 font-semibold">{t("summary.colResult")}</th>
                <th scope="col" className="py-2 font-semibold">{t("summary.colQuality")}</th>
              </tr>
            </thead>
            <tbody>
              {steps.map((s) => {
                if (s.kind === "voice")
                  return (
                    <tr key={s.key} className="border-b border-line last:border-0">
                      <td className="py-2 pr-3">{t("task.voice")}</td>
                      <td className="py-2 pr-3 text-slate">–</td>
                      <td className="py-2 pr-3 font-mono">
                        {voice ? t("summary.syllables", { n: voice.features.syllables, rate: fmt.num(voice.features.rateHz) }) : t("summary.skipped")}
                      </td>
                      <td className="py-2">{voice ? (voice.quality.ok ? t("summary.good") : t("summary.low")) : "–"}</td>
                    </tr>
                  );
                const r = results[s.key];
                return (
                  <tr key={s.key} className="border-b border-line last:border-0">
                    <td className="py-2 pr-3">{t(`task.${s.task}` as Parameters<typeof t>[0])}</td>
                    <td className="py-2 pr-3">{s.hand === "right" ? t("common.right") : t("common.left")}</td>
                    <td className="py-2 pr-3 font-mono">{!r || r === "skipped" ? t("summary.skipped") : describe(r.features, t)}</td>
                    <td className="py-2">{!r || r === "skipped" ? "–" : r.quality.ok ? t("summary.good") : t("summary.lowView")}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>

        <div className="grid gap-x-12 gap-y-8 border-t border-line pt-6 lg:grid-cols-2">
          <DoseQuestion dose={dose} setDose={setDose} locked={save.state !== "idle" && save.state !== "error"} />
          <section aria-labelledby="full-next">
            <h3 id="full-next" className="font-display text-3xl tracking-tight">{t("after.nextTitle")}</h3>
            <ol className="mt-3 flex list-decimal flex-col gap-1.5 pl-6">
              <li>{t("after.nextFull1")}</li>
              <li>{t("after.nextFull2")}</li>
              <li>{t("after.next3")}</li>
            </ol>
            <p className="mt-4 text-slate">{t("after.first")}</p>
          </section>
        </div>

        <div className="flex flex-wrap gap-3">
          <Button onClick={doSave} disabled={nothing || save.state === "saving" || save.state === "saved" || save.state === "queued"}>
            {save.state === "saving" ? t("summary.saving") : save.state === "saved" ? t("summary.savedBtn") : t("summary.save")}
          </Button>
          <Button variant="secondary" onClick={onRestart}>
            {t("summary.again")}
          </Button>
        </div>
        <div aria-live="polite">
          {save.state === "saved" ? (
            <p className="rounded-[var(--radius-control)] bg-wash px-4 py-3">
              {t("summary.saved")}{" "}
              {save.patientId ? (
                <Link className="font-semibold text-pen underline underline-offset-4" href={`/patients/${save.patientId}`}>
                  {t("summary.open")}
                </Link>
              ) : null}
            </p>
          ) : null}
          {doseFailed && (save.state === "saved" || save.state === "queued") ? <p className="mt-3 font-semibold">{t("after.doseFailed")}</p> : null}
          {save.state === "queued" ? <p className="rounded-[var(--radius-control)] border-l-4 border-signal bg-signal-soft px-4 py-3">{t("summary.queued")}</p> : null}
          {save.state === "error" ? (
            <Alert title={t("summary.notSaved")} action={<Button onClick={doSave}>{t("summary.saveAgain")}</Button>}>
              {save.msg}
            </Alert>
          ) : null}
        </div>
      </Card>
      <Disclaimer />
    </div>
  );
}

function describe(f: TapFeatures | TremorFeatures, t: ReturnType<typeof useI18n>["t"]): string {
  if (isTap(f)) return t("summary.movements", { n: f.tapCount, rate: fmt.num(f.rateHz) });
  return f.bandPower > 0 ? t("summary.shake", { hz: fmt.num(f.peakHz) }) : t("summary.noShake");
}
