"use client";
import { analyze, QUALITY, SYNTHETIC_LABEL, synthRecording } from "@motorprint/core";
import { useDeferredValue, useId, useMemo, useRef, useState } from "react";
import { tapFeatures } from "@/lib/format";
import { useI18n } from "@/lib/i18n";
import { PlayButton } from "./PlayButton";
import { useReplay } from "./useReplay";

const START = { rate: 3, size: 100, shrink: 0, uneven: 10, fps: 30, noise: 2 };
type Setting = keyof typeof START;

/** Six dials on a made-up hand. The page knows how many taps it made; the counter has to find them from the landmarks. */
export function CounterLab() {
  const { t } = useI18n();
  const [v, setV] = useState(START);
  const s = useDeferredValue(v);
  const rec = useMemo(
    () =>
      synthRecording({
        task: "tap",
        durationMs: 10000,
        seed: 21,
        rateHz: s.rate,
        amplitude: s.size / 100,
        decrementPerTap: s.shrink / 100,
        itiJitter: s.uneven / 100,
        fps: s.fps,
        noise: s.noise / 1000,
      }),
    [s],
  );
  const truth = rec.label?.taps?.length ?? 0;
  const counted = useMemo(() => tapFeatures(analyze(rec))?.tapCount ?? 0, [rec]);
  const handRef = useRef<HTMLCanvasElement>(null);
  const traceRef = useRef<HTMLCanvasElement>(null);
  const { playing, toggle } = useReplay(rec, handRef, traceRef);
  const set = (k: Setting) => (n: number) => setV((o) => ({ ...o, [k]: n }));
  const diff = counted - truth;

  return (
    <section aria-labelledby="lab-title" className="bleed on-panel bg-panel py-9 text-white sm:py-12">
      <div className="grid gap-x-14 gap-y-8 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.12fr)]">
        <div className="flex flex-col gap-5">
          <h1 id="lab-title" className="text-5xl font-normal sm:text-7xl">
            {t("lab.title")}
          </h1>
          <p className="max-w-[34rem] text-xl leading-snug">{t("lab.lead")}</p>
          <div className="grid gap-x-8 gap-y-4 sm:grid-cols-2">
            <Dial label={t("lab.speed")} value={v.rate} min={0.5} max={6} step={0.1} shown={t("lab.perSecond", { n: v.rate.toFixed(1) })} onChange={set("rate")} />
            <Dial label={t("lab.size")} value={v.size} min={10} max={120} step={5} shown={`${v.size}%`} onChange={set("size")} />
            <Dial label={t("lab.shrink")} value={v.shrink} min={0} max={4} step={0.5} shown={`${v.shrink}%`} onChange={set("shrink")} />
            <Dial label={t("lab.uneven")} value={v.uneven} min={0} max={50} step={5} shown={`${v.uneven}%`} onChange={set("uneven")} />
            <Dial label={t("lab.fps")} value={v.fps} min={10} max={60} step={5} shown={`${v.fps} fps`} onChange={set("fps")} />
            <Dial label={t("lab.noise")} value={v.noise} min={0} max={20} step={1} shown={`${v.noise}`} onChange={set("noise")} />
          </div>
          {v.fps < QUALITY.minFps ? <p className="border-l-4 border-signal pl-4">{t("lab.tooSlow", { min: QUALITY.minFps })}</p> : null}
        </div>
        <div className="flex flex-col gap-4">
          <canvas ref={handRef} role="img" aria-label={t("play.label")} className="h-56 w-full sm:h-72" />
          <canvas ref={traceRef} aria-hidden="true" className="h-24 w-full border-y border-white/35" />
          <dl className="grid grid-cols-3 gap-4" aria-live="polite">
            <Figure label={t("lab.true")} value={String(truth)} />
            <Figure label={t("lab.counted")} value={String(counted)} strong />
            <Figure label={t("val.colErr")} value={diff > 0 ? `+${diff}` : String(diff)} />
          </dl>
          <div className="flex items-center justify-between gap-4">
            <p lang="en" className="text-base">{SYNTHETIC_LABEL}</p>
            <PlayButton playing={playing} onClick={toggle} />
          </div>
        </div>
      </div>
    </section>
  );
}

function Figure({ label, value, strong = false }: { label: string; value: string; strong?: boolean }) {
  return (
    <div>
      <dt className="text-base">{label}</dt>
      <dd className={`font-display text-6xl font-normal tracking-tight leading-none ${strong ? "text-signal" : ""}`}>{value}</dd>
    </div>
  );
}

function Dial({ label, value, min, max, step, shown, onChange }: { label: string; value: number; min: number; max: number; step: number; shown: string; onChange: (n: number) => void }) {
  const id = useId();
  return (
    <div className="flex flex-col">
      <label htmlFor={id} className="flex items-baseline justify-between gap-3">
        <span className="font-semibold">{label}</span>
        <span className="whitespace-nowrap font-mono font-bold text-signal">{shown}</span>
      </label>
      <input
        id={id}
        type="range"
        min={min}
        max={max}
        step={step}
        value={value}
        aria-valuetext={shown}
        onChange={(e) => onChange(Number(e.target.value))}
        className="dial h-10 w-full cursor-pointer"
      />
    </div>
  );
}
