"use client";
import type { Analysis, TapFeatures, TremorFeatures, VoiceAnalysis } from "@motorprint/core";
import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { Disclaimer } from "@/components/Disclaimer";
import { Alert, Button, Card } from "@/components/ui";
import type { saveExam } from "@/lib/api";
import type { Step } from "@/lib/exam/steps";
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
  useEffect(() => headingRef.current?.focus(), []);

  const measured = steps.filter((s) => s.kind === "hand" && results[s.key] && results[s.key] !== "skipped").length;
  const nothing = measured === 0 && !voice;

  async function doSave() {
    setSave({ state: "saving" });
    try {
      const r = await onSave();
      setSave({ state: r.status, patientId: r.patientId });
    } catch (e) {
      setSave({ state: "error", msg: errorText(e) });
    }
  }

  return (
    <div className="flex flex-col gap-6">
      <Card labelledBy="summary-title" className="flex flex-col gap-4">
        <h2 id="summary-title" ref={headingRef} tabIndex={-1} className="text-2xl font-extrabold">
          {t("summary.title")}
        </h2>
        <div className="overflow-x-auto">
          <table className="w-full min-w-[34rem] text-left">
            <caption className="sr-only">Results of each step of the full check</caption>
            <thead className="border-b border-line text-[0.95rem] text-slate">
              <tr>
                <th scope="col" className="py-2 pr-3 font-semibold">Movement</th>
                <th scope="col" className="py-2 pr-3 font-semibold">Hand</th>
                <th scope="col" className="py-2 pr-3 font-semibold">Result</th>
                <th scope="col" className="py-2 font-semibold">Picture quality</th>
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
                        {voice ? `${voice.features.syllables} syllables, ${fmt.num(voice.features.rateHz)}/s` : "Skipped"}
                      </td>
                      <td className="py-2">{voice ? (voice.quality.ok ? "Good" : voice.quality.reasons[0] ?? "Low") : "–"}</td>
                    </tr>
                  );
                const r = results[s.key];
                return (
                  <tr key={s.key} className="border-b border-line last:border-0">
                    <td className="py-2 pr-3">{t(`task.${s.task}` as Parameters<typeof t>[0])}</td>
                    <td className="py-2 pr-3">{s.hand === "right" ? "Right" : "Left"}</td>
                    <td className="py-2 pr-3 font-mono">{!r || r === "skipped" ? "Skipped" : describe(r.features)}</td>
                    <td className="py-2">{!r || r === "skipped" ? "–" : r.quality.ok ? "Good" : "Low: hand not always in view"}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>

        <div className="flex flex-wrap gap-3">
          <Button onClick={doSave} disabled={nothing || save.state === "saving" || save.state === "saved" || save.state === "queued"}>
            {save.state === "saving" ? "Saving…" : save.state === "saved" ? "Saved to my record" : t("summary.save")}
          </Button>
          <Button variant="secondary" onClick={onRestart}>
            {t("summary.again")}
          </Button>
        </div>
        <div aria-live="polite">
          {save.state === "saved" ? (
            <p className="rounded-[var(--radius-control)] bg-mist px-4 py-3">
              {t("summary.saved")}{" "}
              {save.patientId ? (
                <Link className="font-semibold text-teal underline underline-offset-4" href={`/patients/${save.patientId}`}>
                  {t("summary.open")}
                </Link>
              ) : null}
            </p>
          ) : null}
          {save.state === "queued" ? <p className="rounded-[var(--radius-control)] border-l-4 border-signal bg-signal-soft px-4 py-3">{t("summary.queued")}</p> : null}
          {save.state === "error" ? (
            <Alert title="Your results weren't saved." action={<Button onClick={doSave}>Try saving again</Button>}>
              {save.msg}
            </Alert>
          ) : null}
        </div>
      </Card>
      <Disclaimer />
    </div>
  );
}

function describe(f: TapFeatures | TremorFeatures): string {
  if (isTap(f)) return `${f.tapCount} movements, ${fmt.num(f.rateHz)}/s`;
  return f.bandPower > 0 ? `Main shake rhythm ${fmt.num(f.peakHz)}/s` : "No shaking measured";
}
