import Link from "next/link";
import type { ComponentProps, ReactNode } from "react";

type Variant = "primary" | "secondary" | "ghost" | "signal" | "outline";

const base =
  "inline-flex min-h-14 items-center justify-center gap-2 rounded-[var(--radius-control)] px-6 pt-0.5 text-center leading-tight text-[1.0625rem] font-bold transition-colors disabled:cursor-not-allowed disabled:opacity-50";
const variants: Record<Variant, string> = {
  primary: "bg-pen text-white hover:bg-pen-deep",
  secondary: "border-2 border-pen bg-card text-pen hover:bg-wash",
  ghost: "text-pen underline underline-offset-4 hover:text-pen-deep",
  outline: "border-2 border-white text-white hover:bg-white hover:text-pen",
  signal: "bg-signal text-ink hover:bg-white",
};

export function Button({ variant = "primary", className = "", ...props }: ComponentProps<"button"> & { variant?: Variant }) {
  return <button type="button" className={`${base} ${variants[variant]} ${className}`} {...props} />;
}

export function ButtonLink({ variant = "primary", className = "", ...props }: ComponentProps<typeof Link> & { variant?: Variant }) {
  return <Link className={`${base} ${variants[variant]} ${className}`} {...props} />;
}

/** The heading block at the top of a page. */
export function PageHead({ title, lead, children }: { title: ReactNode; lead?: ReactNode; children?: ReactNode }) {
  return (
    <div className="flex max-w-3xl flex-col gap-3 pt-6 sm:pt-10">
      <h1 className="text-4xl font-extrabold sm:text-5xl">{title}</h1>
      {lead ? <p className="text-xl text-slate">{lead}</p> : null}
      {children}
    </div>
  );
}

/** A page section: its title sits in the left margin, like a note beside a chart, and the content beside it. */
export function Section({ id, title, lead, aside, children }: { id: string; title: ReactNode; lead?: ReactNode; aside?: ReactNode; children: ReactNode }) {
  return (
    <section aria-labelledby={id} className="grid gap-x-10 gap-y-5 border-t-2 border-ink pt-5 lg:grid-cols-[15rem_minmax(0,1fr)]">
      <div className="flex flex-col items-start gap-2">
        <h2 id={id} className="text-2xl font-extrabold">
          {title}
        </h2>
        {lead ? <p className="max-w-prose text-base leading-snug text-slate">{lead}</p> : null}
        {aside}
      </div>
      <div className="flex min-w-0 flex-col gap-5">{children}</div>
    </section>
  );
}

/** A bordered panel for controls and results that belong together. Pass labelledBy with the id of its heading. */
export function Card({ children, className = "", labelledBy }: { children: ReactNode; className?: string; labelledBy?: string }) {
  return (
    <section aria-labelledby={labelledBy} className={`rounded-[var(--radius-panel)] border border-line bg-card p-5 sm:p-7 ${className}`}>
      {children}
    </section>
  );
}

/** One figure with its label, ruled on top (validation, report, dashboard). */
export function Stat({ label, value, note }: { label: string; value: ReactNode; note?: ReactNode }) {
  return (
    <div className="border-t-2 border-ink pt-2">
      <dt className="text-base text-slate">{label}</dt>
      <dd className="font-mono text-3xl font-bold">{value}</dd>
      {note ? <dd className="text-sm text-slate">{note}</dd> : null}
    </div>
  );
}

export function Alert({ title, children, action }: { title: string; children?: ReactNode; action?: ReactNode }) {
  return (
    <div role="alert" className="rounded-[var(--radius-control)] border-l-4 border-alert bg-alert-soft px-4 py-3 text-ink">
      <p className="font-semibold">{title}</p>
      {children ? <div className="mt-1 text-[0.95rem]">{children}</div> : null}
      {action ? <div className="mt-3">{action}</div> : null}
    </div>
  );
}

export function Spinner({ label }: { label: string }) {
  return (
    <span role="status" className="inline-flex items-center gap-3 text-slate">
      <svg aria-hidden="true" viewBox="0 0 24 24" className="h-5 w-5 animate-spin motion-reduce:animate-none">
        <circle cx="12" cy="12" r="9" fill="none" stroke="currentColor" strokeOpacity="0.25" strokeWidth="3" />
        <path d="M21 12a9 9 0 0 0-9-9" fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round" />
      </svg>
      {label}
    </span>
  );
}
