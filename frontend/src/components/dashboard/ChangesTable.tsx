import type { Change, Summary } from "@/lib/api";
import { FEATURE, featureValue } from "@/lib/chartTheme";

const HAND: Record<string, string> = { right: "Right", left: "Left" };

/** Per-feature change from the person's own baseline, by hand, with flags where it is larger than normal variation. */
export function ChangesTable({ changes, doseMatching }: { changes: Change[]; doseMatching?: Summary["dose_matching"] }) {
  const flagged = changes.filter((c) => c.exceeds_mdc);
  const rows = [...changes].sort((a, b) => Number(b.exceeds_mdc) - Number(a.exceeds_mdc) || String(a.hand).localeCompare(String(b.hand)));
  return (
    <div className="flex flex-col gap-4">
      {flagged.length ? (
        <div className="rounded-[var(--radius-control)] border-l-4 border-alert bg-alert-soft px-4 py-3">
          <p className="font-semibold">
            {flagged.length === 1 ? "1 change is" : `${flagged.length} changes are`} larger than normal day-to-day variation:
          </p>
          <ul className="mt-1 list-disc pl-5">
            {flagged.map((c) => (
              <li key={`${c.feature}-${c.hand}`}>
                {HAND[c.hand] ?? c.hand} hand, {(FEATURE[c.feature]?.name ?? c.feature).toLowerCase()}: {c.direction === "increase" ? "up" : "down"}{" "}
                {featureValue(c.feature, Math.abs(c.delta))}{" "}
                 from the usual level.
              </li>
            ))}
          </ul>
        </div>
      ) : (
        <p className="rounded-[var(--radius-control)] bg-mist px-4 py-3">No change is larger than normal day-to-day variation.</p>
      )}
      {doseMatching?.note ? <p className="text-[0.95rem] text-slate">{doseMatching.note}</p> : null}
      <div className="overflow-x-auto rounded-[var(--radius-panel)] border border-line bg-card">
        <table className="w-full min-w-[40rem] text-left">
          <caption className="sr-only">Change in each measurement from the usual level, by hand</caption>
          <thead className="border-b border-line text-[0.95rem] text-slate">
            <tr>
              <th scope="col" className="px-4 py-3 font-semibold">Measurement</th>
              <th scope="col" className="px-4 py-3 font-semibold">Hand</th>
              <th scope="col" className="px-4 py-3 text-right font-semibold">Usual</th>
              <th scope="col" className="px-4 py-3 text-right font-semibold">Latest</th>
              <th scope="col" className="px-4 py-3 text-right font-semibold">Change</th>
              <th scope="col" className="px-4 py-3 text-right font-semibold">Normal variation</th>
              <th scope="col" className="px-4 py-3 font-semibold">Flag</th>
            </tr>
          </thead>
          <tbody className="font-mono">
            {rows.map((c) => (
              <tr key={`${c.feature}-${c.hand}`} className={`border-b border-line last:border-0 ${c.exceeds_mdc ? "bg-alert-soft" : ""}`}>
                <th scope="row" className="px-4 py-3 font-sans font-normal">
                  {FEATURE[c.feature]?.name ?? c.feature}
                </th>
                <td className="px-4 py-3 font-sans">{HAND[c.hand] ?? c.hand}</td>
                <td className="px-4 py-3 text-right">{featureValue(c.feature, c.baseline)}</td>
                <td className="px-4 py-3 text-right">{featureValue(c.feature, c.latest)}</td>
                <td className="px-4 py-3 text-right">{featureValue(c.feature, c.delta, true)}</td>
                <td className="px-4 py-3 text-right">±{featureValue(c.feature, c.mdc)}</td>
                <td className="px-4 py-3 font-sans">
                  {c.exceeds_mdc ? <strong className="text-alert">Larger than normal</strong> : <span className="text-slate">Within normal</span>}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
