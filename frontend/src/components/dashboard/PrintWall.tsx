"use client";
import type { Analysis } from "@motorprint/core";
import { useMemo } from "react";
import { MovementPrint } from "@/components/day/MovementPrint";
import { Section } from "@/components/ui";
import type { Session, Summary } from "@/lib/api";
import { useI18n } from "@/lib/i18n";

const DAYS = 10;

/** The latest days at a glance: one print a day, only from checks taken in the comparable hours after a dose. */
export function PrintWall({ sessions, summary }: { sessions: Session[]; summary: Summary }) {
  const { t, lang } = useI18n();
  const { hand, items } = useMemo(() => {
    const usual = new Set((summary.index_series ?? []).filter((p) => p.in_window).map((p) => String(p.session_id)));
    const byDay: Record<"left" | "right", Map<string, { at: string; a: Analysis }>> = { left: new Map(), right: new Map() };
    for (const s of [...sessions].sort((x, y) => x.recorded_at.localeCompare(y.recorded_at))) {
      if (!usual.has(String(s.id))) continue;
      for (const a of s.analyses ?? [])
        if (a.task === "tap" && a.hand && a.quality?.ok !== false && a.events?.length) byDay[a.hand].set(new Date(s.recorded_at).toDateString(), { at: s.recorded_at, a });
    }
    const which = byDay.right.size >= byDay.left.size ? "right" : "left";
    return { hand: which, items: [...byDay[which].values()].slice(-DAYS) } as const;
  }, [sessions, summary]);
  if (items.length < 3) return null;
  return (
    <Section id="print-title" title={t("print.title")} lead={t("print.lead")}>
      <p className="text-lg font-semibold">{t(hand === "right" ? "common.right" : "common.left")}</p>
      <ol className="grid grid-cols-2 gap-x-6 gap-y-6 sm:grid-cols-5">
        {items.map(({ at, a }) => (
          <li key={at}>
            <MovementPrint
              taps={a.events.filter((e) => e.t <= 10_000)}
              label={t("print.label", { n: a.events.filter((e) => e.t <= 10_000).length })}
              className="h-auto w-full"
            />
            <p className="mt-1.5 text-base font-semibold leading-tight">{new Date(at).toLocaleDateString(lang, { month: "short", day: "numeric" })}</p>
          </li>
        ))}
      </ol>
    </Section>
  );
}
