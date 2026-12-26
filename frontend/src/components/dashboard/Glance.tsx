"use client";
import type { DoseResponse, Summary } from "@/lib/api";
import { useI18n } from "@/lib/i18n";

/** The answers people open the record for, before any chart. */
export function Glance({ summary, dr, checks }: { summary: Summary | null; dr: DoseResponse | null; checks: number }) {
  const { t } = useI18n();
  const hrs = (h: number | null | undefined) =>
    h == null
      ? t("glance.notYet")
      : t("glance.after", { v: h < 1 ? t("chart.min", { n: Math.round(h * 60) }) : t("chart.hours", { n: h.toFixed(1) }) });
  const flagged = summary ? summary.changes.filter((c) => c.exceeds_mdc).length : null;
  const items: [string, string][] = [
    [t("glance.changed"), flagged == null ? "–" : String(flagged)],
    [t("glance.on"), dr ? hrs(dr.time_to_on_h) : "–"],
    [t("glance.off"), dr ? hrs(dr.wearing_off_h) : "–"],
    [t("glance.checks"), String(checks)],
  ];
  return (
    <section aria-label={t("glance.title")}>
      <dl className="grid gap-x-8 gap-y-5 border-t border-white/45 pt-5 sm:grid-cols-2 lg:grid-cols-4">
        {items.map(([label, value]) => (
          <div key={label}>
            <dt className="text-base">{label}</dt>
            <dd className={`text-2xl font-extrabold leading-tight ${label === items[0][0] ? "text-signal" : ""}`}>{value}</dd>
          </div>
        ))}
      </dl>
    </section>
  );
}
