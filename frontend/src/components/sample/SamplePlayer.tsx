"use client";
import { analyze, SYNTHETIC_LABEL, synthRecording } from "@motorprint/core";
import { useMemo, useRef, useState } from "react";
import { fmt, tapFeatures } from "@/lib/format";
import { useI18n } from "@/lib/i18n";
import { PlayButton } from "./PlayButton";
import { useReplay } from "./useReplay";

const PRESETS = {
  before: { rateHz: 2.3, amplitude: 0.62, decrementPerTap: 0.021, itiJitter: 0.24, seed: 4 },
  after: { rateHz: 3.6, amplitude: 1, decrementPerTap: 0.002, itiJitter: 0.07, seed: 9 },
} as const;
type Which = keyof typeof PRESETS;
const LABEL: Record<Which, string> = { before: "Just before a dose", after: "Two hours after" };

/** The home page's live example: one made-up hand, two moments in the day, measured by the real counting code. */
export function SamplePlayer() {
  const { t } = useI18n();
  const [which, setWhich] = useState<Which>("before");
  const recs = useMemo(
    () => ({
      before: synthRecording({ task: "tap", durationMs: 10000, fps: 30, ...PRESETS.before }),
      after: synthRecording({ task: "tap", durationMs: 10000, fps: 30, ...PRESETS.after }),
    }),
    [],
  );
  const measured = useMemo(() => ({ before: tapFeatures(analyze(recs.before)), after: tapFeatures(analyze(recs.after)) }), [recs]);
  const handRef = useRef<HTMLCanvasElement>(null);
  const traceRef = useRef<HTMLCanvasElement>(null);
  const { count, playing, toggle } = useReplay(recs[which], handRef, traceRef);
  const rows = [
    ["Taps in 10 seconds", (w: Which) => String(measured[w]?.tapCount ?? "–")],
    ["Taps a second", (w: Which) => fmt.num(measured[w]?.rateHz ?? NaN)],
    ["Opening kept by the last taps", (w: Which) => fmt.pct(measured[w]?.decrementRatio ?? NaN)],
    ["Rhythm variation", (w: Which) => fmt.pct(measured[w]?.itiCV ?? NaN)],
  ] as const;

  return (
    <div className="flex flex-col gap-4">
      <div className="grid grid-cols-[1fr_auto] items-end gap-4">
        <canvas ref={handRef} role="img" aria-label={t("play.label")} className="h-56 w-full sm:h-80" />
        <div className="pb-2 text-right">
          <p className="font-semibold">Taps counted</p>
          <p className="font-display text-8xl font-normal tracking-tight leading-none text-signal sm:text-9xl">{count}</p>
        </div>
      </div>
      <canvas ref={traceRef} aria-hidden="true" className="h-24 w-full border-y border-white/35 sm:h-28" />
      <div className="flex flex-wrap items-center justify-between gap-3">
        <fieldset className="flex flex-wrap">
          <legend className="sr-only">Moment in the day</legend>
          {(["before", "after"] as const).map((w) => (
            <label
              key={w}
              className="inline-flex min-h-12 cursor-pointer items-center border-2 border-white px-4 pt-0.5 font-bold first-of-type:rounded-l-[var(--radius-control)] last-of-type:-ml-0.5 last-of-type:rounded-r-[var(--radius-control)] has-[:checked]:bg-white has-[:checked]:text-pen has-[:focus-visible]:outline has-[:focus-visible]:outline-3 has-[:focus-visible]:outline-offset-2 has-[:focus-visible]:outline-signal"
            >
              <input type="radio" name="moment" value={w} checked={which === w} onChange={() => setWhich(w)} className="sr-only" />
              {LABEL[w]}
            </label>
          ))}
        </fieldset>
        <PlayButton playing={playing} onClick={toggle} />
      </div>
      <table className="w-full text-left">
        <caption className="sr-only">The same made-up hand measured at both moments</caption>
        <thead>
          <tr className="border-b border-white/45 text-base">
            <th scope="col" className="py-1.5 pr-3 font-semibold">Measured</th>
            {(["before", "after"] as const).map((w) => (
              <th key={w} scope="col" className="py-1.5 pl-3 text-right font-semibold">
                {LABEL[w]}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map(([name, get]) => (
            <tr key={name} className="border-b border-white/25 last:border-0">
              <th scope="row" className="py-1.5 pr-3 font-normal">{name}</th>
              {(["before", "after"] as const).map((w) => (
                <td key={w} className={`py-1.5 pl-3 text-right font-mono text-xl font-bold ${which === w ? "text-signal" : ""}`}>
                  {get(w)}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
      <p className="text-base text-white/90">{SYNTHETIC_LABEL}: a drawn hand, counted live by the same code the camera test uses.</p>
    </div>
  );
}
