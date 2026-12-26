"use client";
import { SYNTHETIC_LABEL } from "@motorprint/core";
import { useCallback, useEffect, useRef, useState } from "react";
import { OpenDemoButton } from "@/components/OpenDemoButton";
import { PlayButton } from "@/components/sample/PlayButton";
import { ButtonLink } from "@/components/ui";
import { useDay, type useMoments } from "./useDay";

const SKIES = ["night", "dawn", "day", "dusk"] as const;

/** The home page's opening: one hand on one made-up morning. Scrolling moves through the day; the real counter runs throughout. */
export function DayStage({ moments }: { moments: ReturnType<typeof useMoments> }) {
  const wrap = useRef<HTMLElement>(null);
  const hand = useRef<HTMLCanvasElement>(null);
  const rings = useRef<HTMLCanvasElement>(null);
  const trace = useRef<HTMLCanvasElement>(null);
  const [step, setStep] = useState(0); // 0 = opening, 1–4 = the four moments
  const active = Math.max(0, step - 1);
  const { count, playing, toggle } = useDay(moments, active, { stage: wrap, hand, rings, trace });
  const m = moments[active];

  useEffect(() => {
    const root = document.documentElement;
    const onScroll = () => {
      const el = wrap.current;
      if (!el) return;
      const r = el.getBoundingClientRect();
      const span = Math.max(1, r.height - window.innerHeight);
      const p = Math.min(1, Math.max(0, -r.top / span));
      const next = Math.min(moments.length, Math.round(p * moments.length));
      setStep(next);
      root.dataset.sky = r.bottom < 72 ? "page" : moments[Math.max(0, next - 1)].sky;
    };
    onScroll();
    window.addEventListener("scroll", onScroll, { passive: true });
    window.addEventListener("resize", onScroll);
    return () => {
      window.removeEventListener("scroll", onScroll);
      window.removeEventListener("resize", onScroll);
      delete root.dataset.sky;
    };
  }, [moments]);

  const go = useCallback(
    (n: number) => {
      const el = wrap.current;
      if (!el) return;
      const calm = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
      const top = el.getBoundingClientRect().top + window.scrollY + (n / moments.length) * (el.offsetHeight - window.innerHeight);
      window.scrollTo({ top, behavior: calm ? "auto" : "smooth" });
    },
    [moments.length],
  );

  return (
    <section ref={wrap} aria-labelledby="hero-title" className="day-wrap" style={{ height: `calc(100svh + ${moments.length * 78}svh)` }}>
      <div className="day-stage" data-sky={m.sky}>
        {SKIES.map((s) => (
          <div key={s} aria-hidden="true" className={`sky sky-${s}`} data-on={s === m.sky} />
        ))}
        <canvas ref={rings} aria-hidden="true" className="day-rings" />
        <canvas ref={hand} role="img" aria-label="A drawn hand tapping its index finger and thumb together" className="day-hand" />

        <div className="day-words" aria-live="polite">
          {step === 0 ? (
            <div key="open" className="day-in">
              <h1 id="hero-title" className="day-title is-open">
                See your dose <em>at work.</em>
              </h1>
              <p className="day-lead">
                MotorPrint uses your phone or laptop camera to measure how your hand moves before and after your medicine. It&apos;s
                made for people living with Parkinson&apos;s or Huntington&apos;s.
              </p>
              <div className="flex flex-wrap items-center gap-x-6 gap-y-3 pt-2">
                <ButtonLink href="/test" variant="signal">
                  Start a tapping test
                </ButtonLink>
                <button type="button" onClick={() => go(1)} className="day-link">
                  Scroll through one morning
                </button>
              </div>
            </div>
          ) : (
            <div key={m.id} className="day-in">
              <h1 id="hero-title" className="day-title">
                {m.title[0]} <em>{m.title[1]}</em>
              </h1>
              <p className="day-lead">{m.body}</p>
              <dl className="flex flex-wrap gap-x-9 gap-y-2 pt-1">
                <Fact label="Taps a second" value={(m.f?.rateHz ?? 0).toFixed(1)} />
                <Fact label="Opening kept to the end" value={`${Math.round((m.f?.decrementRatio ?? 0) * 100)}%`} />
              </dl>
              {step === moments.length ? (
                <div className="pt-2">
                  <OpenDemoButton variant="outline">See two weeks of a demo patient</OpenDemoButton>
                </div>
              ) : null}
            </div>
          )}
        </div>

        <div className="day-count">
          <p>Taps counted</p>
          <p className="day-number">{count}</p>
          <PlayButton playing={playing} onClick={toggle} />
        </div>

        <div className="day-foot">
          <canvas ref={trace} aria-hidden="true" className="day-trace" />
          <ol className="day-rail" style={{ "--at": step === 0 ? 0 : (step - 0.5) / moments.length } as React.CSSProperties}>
            {moments.map((x, i) => (
              <li key={x.id}>
                <button type="button" onClick={() => go(i + 1)} aria-current={step === i + 1 ? "step" : undefined}>
                  <span className="day-clock">{x.clock}</span>
                  <span className="day-short">{x.short}</span>
                </button>
              </li>
            ))}
          </ol>
          <p className="day-note">{SYNTHETIC_LABEL}: a made-up hand and dose, counted live by the same code the camera test uses.</p>
        </div>
      </div>
    </section>
  );
}

function Fact({ label, value }: { label: string; value: string }) {
  return (
    <div>
      <dt className="text-base opacity-85">{label}</dt>
      <dd className="font-display text-4xl leading-tight">{value}</dd>
    </div>
  );
}
