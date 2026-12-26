import { Disclaimer } from "@/components/Disclaimer";
import { OpenDemoButton } from "@/components/OpenDemoButton";
import { SamplePlayer } from "@/components/sample/SamplePlayer";
import { ButtonLink, Section } from "@/components/ui";

const TASKS = [
  ["Tap finger and thumb", "Speed, opening size, rhythm, pauses, and how much the taps shrink"],
  ["Open and close the hand", "Speed, size and rhythm of the whole hand"],
  ["Turn the palm", "Speed and range of the turn"],
  ["Rest the hand", "Shaking at rest, and how fast it is"],
  ["Hold the hand out", "Shaking while holding still"],
  ["Say pa-ta-ka", "Syllables a second and how even they are"],
] as const;

const FLAG_STEPS = [
  ["Your own usual level", "The first checks set a baseline for each hand. You are compared with yourself, never with other people."],
  ["The same time after medicine", "Checks taken at a similar time after a dose are compared, so a wearing-off dose isn't mistaken for a lasting change."],
  ["Bigger than normal variation", "Everyone's movement goes up and down a little from day to day. Only a change larger than that is flagged."],
] as const;

export default function Home() {
  return (
    // The home page is English only; marked so screen readers use an English voice whatever language is chosen.
    <div lang="en" className="flex flex-col gap-16">
      <section aria-labelledby="hero-title" className="bleed on-panel bg-panel py-10 text-white sm:py-14">
        <div className="grid gap-x-14 gap-y-10 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.12fr)]">
          <div className="flex flex-col items-start gap-6 lg:pt-6">
            <h1 id="hero-title" className="text-5xl font-extrabold sm:text-6xl lg:text-7xl">
              Your movement changes through the day. Measure it.
            </h1>
            <p className="max-w-[34rem] text-xl leading-snug">
              MotorPrint watches your hand through your phone or laptop camera for ten seconds and counts every tap. Log
              your medicine times and it shows how your movement rises and fades around each dose, for you and your doctor.
              It&apos;s made for people living with Parkinson&apos;s or Huntington&apos;s.
            </p>
            <div className="flex flex-wrap items-center gap-3">
              <ButtonLink href="/test" variant="signal">
                Start a tapping test
              </ButtonLink>
              <OpenDemoButton variant="outline">See two weeks of a demo patient</OpenDemoButton>
            </div>
            <p className="max-w-[34rem] border-l-4 border-signal pl-4">
              The video never leaves your device. When you save a check, only the measurements are sent: tap
              times, sizes and a short movement trace.
            </p>
          </div>
          <SamplePlayer />
        </div>
      </section>

      <Section id="tasks-title" title="Six short movements" lead="The full check takes about four minutes for both hands. A voice reads each step out loud, in English, Spanish or Hindi." aside={<ButtonLink href="/exam" variant="secondary" className="mt-2">Start the full check</ButtonLink>}>
        <dl>
          {TASKS.map(([task, what]) => (
            <div key={task} className="grid gap-x-8 border-b border-line py-3.5 first:pt-0 last:border-0 sm:grid-cols-[17rem_1fr] sm:items-baseline">
              <dt className="text-xl font-bold">{task}</dt>
              <dd className="text-slate">{what}</dd>
            </div>
          ))}
        </dl>
      </Section>

      <Section id="flag-title" title="When a change counts" lead="One slow morning isn't news. Three things have to be true before MotorPrint flags a change.">
        <ol className="flex flex-col">
          {FLAG_STEPS.map(([title, body]) => (
            <li key={title} className="border-b border-line py-3.5 first:pt-0 last:border-0">
              <h3 className="text-xl font-bold">{title}</h3>
              <p className="max-w-[60ch] text-slate">{body}</p>
            </li>
          ))}
        </ol>
      </Section>

      <Section id="limits-title" title="What it can't tell you yet" aside={<ButtonLink href="/validation" variant="secondary" className="mt-2">Test the counter yourself</ButtonLink>}>
        <p className="max-w-[62ch] text-xl leading-snug">
          The counting has been tested on 162 computer-made hand recordings, where the true number of taps is known. It has
          not been tested with people who have Parkinson&apos;s or Huntington&apos;s, and it can&apos;t say why
          movement changed.
        </p>
      </Section>

      <Disclaimer />
    </div>
  );
}
