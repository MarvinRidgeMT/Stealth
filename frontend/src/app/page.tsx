"use client";
import { Disclaimer } from "@/components/Disclaimer";
import { DayStage } from "@/components/day/DayStage";
import { MovementPrint } from "@/components/day/MovementPrint";
import { useMoments } from "@/components/day/useDay";
import { OpenDemoButton } from "@/components/OpenDemoButton";
import { ButtonLink } from "@/components/ui";

const TASKS = ["Tap finger and thumb", "Open and close the hand", "Turn the palm", "Rest the hand", "Hold the hand out", "Say pa-ta-ka"];

const RULES = [
  ["You against you", "Your first checks set your own usual level for each hand. You're never compared with other people."],
  ["Same time after medicine", "Checks taken at a similar time after a dose are compared, so a fading dose isn't mistaken for a lasting change."],
  ["Bigger than a normal wobble", "Everyone's movement goes up and down from day to day. Only a change larger than that is flagged."],
] as const;

export default function Home() {
  const moments = useMoments();
  return (
    // The home page is English only; marked so screen readers use an English voice whatever language is chosen.
    <div lang="en" className="flex flex-col">
      <DayStage moments={moments} />

      <section aria-labelledby="print-title" className="grid gap-10 py-20 sm:py-28">
        <div className="grid items-end gap-x-16 gap-y-5 lg:grid-cols-2">
          <h2 id="print-title" className="text-6xl sm:text-8xl">
            Every test leaves <em>a print.</em>
          </h2>
          <p className="max-w-[34em] text-xl leading-snug text-slate">
            Time runs from the center to the edge. Each ring is one tap: a wider opening draws a thicker ring, and a pause
            leaves a gap. These four come from the hand you just watched.
          </p>
        </div>
        <ul className="grid grid-cols-2 gap-x-6 gap-y-10 lg:grid-cols-4">
          {moments.map((m) => (
            <li key={m.id}>
              <MovementPrint
                taps={m.analysis.events}
                className={`h-auto w-full ${m.id === "best" ? "text-lefthand" : "text-ink"}`}
                label={`Print of ${m.analysis.events.length} taps at ${m.clock}`}
              />
              <p className="mt-3 font-display text-2xl leading-tight">{m.short}</p>
              <p className="text-slate">
                {m.clock}, {m.f?.tapCount} taps
              </p>
            </li>
          ))}
        </ul>
      </section>

      <section aria-labelledby="flag-title" className="grid gap-x-16 gap-y-10 border-t border-ink/40 py-20 lg:grid-cols-[minmax(0,5fr)_minmax(0,7fr)]">
        <h2 id="flag-title" className="text-5xl sm:text-7xl">
          One slow morning <em>isn&apos;t news.</em>
        </h2>
        <ol className="flex flex-col">
          {RULES.map(([title, body]) => (
            <li key={title} className="border-b border-line py-6 first:pt-1 last:border-0">
              <h3 className="font-display text-3xl tracking-tight">{title}</h3>
              <p className="mt-1.5 max-w-[56ch] text-slate">{body}</p>
            </li>
          ))}
        </ol>
      </section>

      <section aria-labelledby="try-title" className="bleed on-panel bg-panel py-20 text-white sm:py-28">
        <div className="grid items-start gap-x-16 gap-y-10 lg:grid-cols-[minmax(0,7fr)_minmax(0,5fr)]">
          <div className="flex flex-col items-start gap-7">
            <h2 id="try-title" className="text-6xl sm:text-8xl">
              Now try <em>your hand.</em>
            </h2>
            <p className="max-w-[32em] text-xl leading-snug">
              Ten seconds of tapping, no sign-up. The video never leaves your device. If you save a check, only the
              measurements are sent: tap times, sizes and a short movement trace.
            </p>
            <div className="flex flex-wrap gap-3">
              <ButtonLink href="/test" variant="signal">Start a tapping test</ButtonLink>
              <OpenDemoButton variant="outline">See the demo patient</OpenDemoButton>
            </div>
          </div>
          <div>
            <h3 className="text-xl font-semibold">The full check, about four minutes</h3>
            <ul className="mt-3">
              {TASKS.map((task) => (
                <li key={task} className="border-t border-white/30 py-2.5 font-display text-2xl">
                  {task}
                </li>
              ))}
            </ul>
            <ButtonLink href="/exam" variant="outline" className="mt-4">Start the full check</ButtonLink>
          </div>
        </div>
      </section>

      <section aria-labelledby="limits-title" className="grid gap-x-16 gap-y-6 py-20 lg:grid-cols-[minmax(0,5fr)_minmax(0,7fr)]">
        <h2 id="limits-title" className="text-4xl sm:text-5xl">What it can&apos;t tell you yet</h2>
        <div className="flex flex-col items-start gap-6">
          <p className="max-w-[56ch] text-xl leading-snug">
            The counting has been tested on 162 computer-made hand recordings, where the true number of taps is known. It has
            not been tested with people who have Parkinson&apos;s or Huntington&apos;s, and it can&apos;t say why movement changed.
          </p>
          <ButtonLink href="/validation" variant="secondary">Test the counter yourself</ButtonLink>
          <Disclaimer />
        </div>
      </section>
    </div>
  );
}
