"use client";
import { useI18n } from "@/lib/i18n";

/** Text alternative for a chart: the plotted numbers as a table, behind a disclosure. */
export function ChartDataTable({ caption, cols, rows }: { caption: string; cols: string[]; rows: (string | number)[][] }) {
  const { t } = useI18n();
  if (!rows.length) return null;
  return (
    <details className="text-sm">
      <summary className="inline-flex min-h-11 cursor-pointer items-center font-semibold text-teal underline underline-offset-4">{t("chart.showTable")}</summary>
      <div className="mt-2 max-h-72 overflow-auto rounded-[var(--radius-control)] border border-line" tabIndex={0} role="region" aria-label={caption}>
        <table className="w-full text-left">
          <caption className="sr-only">{caption}</caption>
          <thead className="border-b border-line text-slate">
            <tr>
              {cols.map((c) => (
                <th key={c} scope="col" className="px-3 py-2 font-semibold">
                  {c}
                </th>
              ))}
            </tr>
          </thead>
          <tbody className="font-mono">
            {rows.map((r, i) => (
              <tr key={i} className="border-b border-line last:border-0">
                {r.map((v, j) => (
                  <td key={j} className="px-3 py-1.5">
                    {v}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </details>
  );
}
