import { Disclaimer } from "@/components/Disclaimer";
import { ButtonLink } from "@/components/ui";

/** Illustrative thumb–index opening trace: 12 taps, slowly shrinking. Drawn, not recorded. */
function heroTrace() {
  const W = 960;
  const H = 260;
  const taps = 12;
  const pts: string[] = [];
  const peaks: { x: number; y: number }[] = [];
  const steps = 480;
  for (let i = 0; i <= steps; i++) {
    const u = i / steps;
    const phase = u * taps * Math.PI * 2;
    const amp = 1 - 0.32 * u; // gradual reduction in opening size
    const open = (1 - Math.cos(phase)) / 2; // 0 closed .. 1 open
    const x = 20 + u * (W - 40);
    const y = H - 34 - open * amp * (H - 70);
    pts.push(`${x.toFixed(1)},${y.toFixed(1)}`);
  }
  for (let k = 0; k < taps; k++) {
    const u = (k + 0.5) / taps;
    const amp = 1 - 0.32 * u;
    peaks.push({ x: 20 + u * (W - 40), y: H - 34 - amp * (H - 70) });
  }
  return { W, H, d: `M${pts.join(" L")}`, peaks };
}

export default function Home() {
  const { W, H, d, peaks } = heroTrace();
  return (
    // The home page is English only; marked so screen readers use an English voice whatever language is chosen.
    <div lang="en" className="flex flex-col gap-16 pt-6 sm:pt-10">
      <section aria-labelledby="hero-title" className="grid gap-10 lg:grid-cols-[1fr_1.15fr] lg:items-center">
        <div className="flex max-w-xl flex-col gap-6">
          <h1 id="hero-title" className="text-4xl font-extrabold sm:text-5xl">
            Ten seconds of finger tapping, measured the same way every time.
          </h1>
          <p className="text-lg text-slate">
            MotorPrint uses your device&apos;s camera to count finger taps and measure their speed, size and rhythm. It is
            made for people living with Parkinson&apos;s or Huntington&apos;s, and for the clinicians who see them between
            visits. The video stays on your device.
          </p>
          <div className="flex flex-wrap gap-3">
            <ButtonLink href="/exam">Start the full check</ButtonLink>
            <ButtonLink href="/test" variant="secondary">
              Quick tapping test
            </ButtonLink>
            <ButtonLink href="/demo" variant="ghost">
              Look at a demo patient
            </ButtonLink>
          </div>
        </div>

        <figure className="on-panel overflow-hidden rounded-[var(--radius-panel)] bg-panel p-5 text-white sm:p-7">
          <div className="flex items-end justify-between gap-4">
            <p className="text-[0.95rem] text-white/80">Distance between thumb and index finger</p>
            <p className="font-mono text-5xl font-medium leading-none text-signal sm:text-6xl" aria-hidden="true">
              12
            </p>
          </div>
          <svg viewBox={`0 0 ${W} ${H}`} className="mt-4 h-auto w-full" role="img" aria-label="Illustration of a tapping trace with 12 taps that slowly get smaller">
            <line x1="20" x2={W - 20} y1={H - 34} y2={H - 34} stroke="white" strokeOpacity="0.18" />
            <path d={d} className="trace-draw" style={{ ["--len" as string]: 4200 }} fill="none" stroke="#e0a526" strokeWidth="3.5" strokeLinejoin="round" strokeLinecap="round" />
            {peaks.map((p, i) => (
              <g key={i} className="tick-in" style={{ animationDelay: `${0.3 + (i / peaks.length) * 2.4}s` }}>
                <circle cx={p.x} cy={p.y} r="5" fill="#0c2a31" stroke="#e0a526" strokeWidth="2.5" />
                <text x={p.x} y={H - 10} textAnchor="middle" fill="white" fillOpacity="0.65" fontSize="15">
                  {i + 1}
                </text>
              </g>
            ))}
          </svg>
          <figcaption className="mt-2 text-sm text-white/70">Illustration. Each circle is one counted tap.</figcaption>
        </figure>
      </section>

      <section aria-labelledby="how-title" className="flex flex-col gap-6">
        <h2 id="how-title" className="text-2xl font-extrabold sm:text-3xl">
          How a check works
        </h2>
        <ol className="grid gap-4 md:grid-cols-3">
          {[
            ["Allow the camera", "Hold one hand up inside the outline. MotorPrint checks the light, distance and speed first."],
            ["Tap for 10 seconds", "Tap your index finger and thumb together, as fast and as wide as you can. A voice counts you in."],
            ["Read and share", "See your tap count, speed, rhythm and any change in size. Save it to your record for your clinician."],
          ].map(([title, body], i) => (
            <li key={title} className="flex gap-4 border-t-2 border-ink pt-4">
              <span className="font-mono text-2xl font-medium text-teal" aria-hidden="true">
                {i + 1}
              </span>
              <div>
                <h3 className="text-lg font-bold">{title}</h3>
                <p className="mt-1 text-slate">{body}</p>
              </div>
            </li>
          ))}
        </ol>
      </section>

      <section aria-labelledby="privacy-title" className="grid gap-6 rounded-[var(--radius-panel)] bg-mist p-6 sm:p-8 md:grid-cols-2">
        <h2 id="privacy-title" className="text-2xl font-extrabold sm:text-3xl">
          What leaves your device
        </h2>
        <div className="flex flex-col gap-3">
          <p>
            Only the numbers: tap times, sizes and a short movement trace, plus any medication times you choose to log.
          </p>
          <p className="text-slate">
            Video and sound are processed inside your browser and are never recorded or uploaded.
          </p>
        </div>
      </section>

      <Disclaimer />
    </div>
  );
}
