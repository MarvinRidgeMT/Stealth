"use client";
import type { Change, Summary } from "@/lib/api";
import { featureLabel, featureValue } from "@/lib/chartTheme";
import { useI18n } from "@/lib/i18n";

/** Per-feature change from the person's own baseline, by hand, with flags where it is larger than normal variation. */
export function ChangesTable({ changes, doseMatching }: { changes: Change[]; doseMatching?: Summary["dose_matching"] }) {
  const { t } = useI18n();
  const hand = (h: string) => (h === "right" ? t("common.right") : h === "left" ? t("common.left") : h);
  const flagged = changes.filter((c) => c.exceeds_mdc);
  const rows = [...changes].sort((a, b) => Number(b.exceeds_mdc) - Number(a.exceeds_mdc) || String(a.hand).localeCompare(String(b.hand)));
  return (
    <div className="flex flex-col gap-4">
      {flagged.length ? (
        <div className="rounded-[var(--radius-control)] border-l-4 border-alert bg-alert-soft px-4 py-3">
          <p className="font-semibold">{flagged.length === 1 ? t("chg.flagged1") : t("chg.flagged", { n: flagged.length })}</p>
          <ul className="mt-1 list-disc pl-5">
            {flagged.map((c) => (
              <li key={`${c.feature}-${c.hand}`}>
                {t("chg.item", {
                  hand: hand(c.hand),
                  feature: featureLabel(c.feature, t).toLowerCase(),
                  dir: c.direction === "increase" ? t("chg.up") : t("chg.down"),
                  value: featureValue(c.feature, Math.abs(c.delta)),
                })}
              </li>
            ))}
          </ul>
        </div>
      ) : (
        <p className="rounded-[var(--radius-control)] bg-mist px-4 py-3">{t("chg.none")}</p>
      )}
      {doseMatching?.note ? (
        <p lang="en" className="text-[0.95rem] text-slate">
          {doseMatching.note}
        </p>
      ) : null}
      <div
        className="overflow-x-auto rounded-[var(--radius-panel)] border border-line bg-card"
        tabIndex={0}
        role="region"
        aria-label={t("common.scrollTable", { name: t("chg.caption") })}
      >
        <table className="w-full min-w-[40rem] text-left">
          <caption className="sr-only">{t("chg.caption")}</caption>
          <thead className="border-b border-line text-[0.95rem] text-slate">
            <tr>
              <th scope="col" className="px-4 py-3 font-semibold">{t("chg.colMeasure")}</th>
              <th scope="col" className="px-4 py-3 font-semibold">{t("dash.colHand")}</th>
              <th scope="col" className="px-4 py-3 text-right font-semibold">{t("chg.colUsual")}</th>
              <th scope="col" className="px-4 py-3 text-right font-semibold">{t("chg.colLatest")}</th>
              <th scope="col" className="px-4 py-3 text-right font-semibold">{t("chg.colChange")}</th>
              <th scope="col" className="px-4 py-3 text-right font-semibold">{t("chg.colNormal")}</th>
              <th scope="col" className="px-4 py-3 font-semibold">{t("chg.colFlag")}</th>
            </tr>
          </thead>
          <tbody className="font-mono">
            {rows.map((c) => (
              <tr key={`${c.feature}-${c.hand}`} className={`border-b border-line last:border-0 ${c.exceeds_mdc ? "bg-alert-soft" : ""}`}>
                <th scope="row" className="px-4 py-3 font-sans font-normal">
                  {featureLabel(c.feature, t)}
                </th>
                <td className="px-4 py-3 font-sans">{hand(c.hand)}</td>
                <td className="px-4 py-3 text-right">{featureValue(c.feature, c.baseline)}</td>
                <td className="px-4 py-3 text-right">{featureValue(c.feature, c.latest)}</td>
                <td className="px-4 py-3 text-right">{featureValue(c.feature, c.delta, true)}</td>
                <td className="px-4 py-3 text-right">±{featureValue(c.feature, c.mdc)}</td>
                <td className="px-4 py-3 font-sans">
                  {c.exceeds_mdc ? <strong className="text-alert">{t("chg.larger")}</strong> : <span className="text-slate">{t("chg.within")}</span>}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
