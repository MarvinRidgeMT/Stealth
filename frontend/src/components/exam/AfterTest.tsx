"use client";
import type { Analysis, TapFeatures } from "@motorprint/core";
import { useEffect, useState } from "react";
import { getStoredPatientId, listSessions } from "@/lib/api";
import { fmt, tapFeatures } from "@/lib/format";
import { useI18n } from "@/lib/i18n";

const HOURS = [0, 0.5, 1, 2, 3, 4] as const;

/** After a test: what the numbers can and can't say, the last test beside this one, the medicine time, and what to do next. */
export function AfterTest({ analysis, dose, setDose, locked }: { analysis: Analysis; dose: number | null; setDose: (h: number | null) => void; locked: boolean }) {
  const { t } = useI18n();
  const [last, setLast] = useState<{ at: string; f: TapFeatures } | null>(null);
  const now = tapFeatures(analysis);

  useEffect(() => {
    setDose(null);
    const id = getStoredPatientId();
    if (!id) return;
    let live = true;
    listSessions(id)
      .then((sessions) => {
        const prev = [...sessions]
          .sort((a, b) => b.recorded_at.localeCompare(a.recorded_at))
          .flatMap((s) => (s.analyses ?? []).filter((a) => a.task === "tap" && a.hand === analysis.hand && a.quality?.ok !== false).map((a) => ({ at: s.recorded_at, f: tapFeatures(a) })))
          .find((x) => x.f && x.f.tapCount > 0);
        if (live && prev?.f) setLast({ at: prev.at, f: prev.f });
      })
      .catch(() => {}); // no earlier record: the first-test wording stands
    return () => {
      live = false;
    };
    // One look-up per result: this component is keyed by take.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  return (
    <div className="grid gap-x-12 gap-y-8 border-t border-ink/40 pt-7 lg:grid-cols-2">
      <section aria-labelledby="mean-title" className="flex flex-col gap-3">
        <h3 id="mean-title" className="font-display text-3xl tracking-tight">{t("after.meanTitle")}</h3>
        {last && now ? (
          <>
            <p>{t("after.since", { when: fmt.dateTime(last.at) })}</p>
            <ul className="flex flex-col gap-1.5 text-lg font-semibold">
              <li>{t("after.speed", { a: fmt.num(last.f.rateHz), b: fmt.num(now.rateHz) })}</li>
              <li>{t("after.size", { a: fmt.pct(last.f.decrementRatio), b: fmt.pct(now.decrementRatio) })}</li>
              <li>{t("after.rhythm", { a: fmt.pct(last.f.itiCV), b: fmt.pct(now.itiCV) })}</li>
            </ul>
            <p className="text-slate">{t("after.wobble")}</p>
          </>
        ) : (
          <p className="text-lg">{t("after.first")}</p>
        )}
        <h3 className="mt-3 font-display text-3xl tracking-tight">{t("after.nextTitle")}</h3>
        <ol className="flex list-decimal flex-col gap-1.5 pl-6">
          <li>{t("after.next1")}</li>
          <li>{t("after.next2")}</li>
          <li>{t("after.next3")}</li>
        </ol>
      </section>
      <DoseQuestion dose={dose} setDose={setDose} locked={locked} />
    </div>
  );
}

/** The medicine time decides which tests are comparable, so it is asked right after a test. Optional. */
export function DoseQuestion({ dose, setDose, locked }: { dose: number | null; setDose: (h: number | null) => void; locked: boolean }) {
  const { t } = useI18n();
  const label = (h: number) => (h === 0 ? t("after.now") : h === 0.5 ? t("after.half") : h === 1 ? t("after.h1") : t("after.h", { n: h }));
  return (
    <fieldset disabled={locked} className="flex min-w-0 flex-col gap-3 disabled:opacity-60">
      <legend className="mb-3 font-display text-3xl tracking-tight">{t("after.doseTitle")}</legend>
      <p className="text-slate">{t("after.doseWhy")}</p>
      <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
        {[...HOURS, null].map((h) => (
          <label
            key={String(h)}
            className={`${h === null ? "col-span-2 sm:col-span-3 " : ""}flex min-h-14 cursor-pointer items-center justify-center rounded-full border border-ink/40 bg-card px-3 text-center font-semibold leading-tight has-[:checked]:border-ink has-[:checked]:bg-ink has-[:checked]:text-white has-[:focus-visible]:outline has-[:focus-visible]:outline-3 has-[:focus-visible]:outline-offset-2 has-[:focus-visible]:outline-pen`}
          >
            <input type="radio" name="since-dose" checked={dose === h} onChange={() => setDose(h)} className="sr-only" />
            {h === null ? t("after.none") : label(h)}
          </label>
        ))}
      </div>
    </fieldset>
  );
}

/** When a dose was taken, from "how long ago". */
export const doseTakenAt = (hoursAgo: number) => new Date(Date.now() - hoursAgo * 3_600_000).toISOString();
