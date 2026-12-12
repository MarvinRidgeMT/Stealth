import Link from "next/link";
import type { ComponentProps, ReactNode } from "react";

type Variant = "primary" | "secondary" | "ghost" | "signal";

const base =
  "inline-flex min-h-12 items-center justify-center gap-2 rounded-[var(--radius-control)] px-5 text-base font-semibold transition-colors disabled:cursor-not-allowed disabled:opacity-50";
const variants: Record<Variant, string> = {
  primary: "bg-teal text-white hover:bg-teal-deep",
  secondary: "border-2 border-teal bg-card text-teal hover:bg-mist",
  ghost: "text-teal underline underline-offset-4 hover:text-teal-deep",
  signal: "bg-signal text-ink hover:bg-[#f0b93a]",
};

export function Button({ variant = "primary", className = "", ...props }: ComponentProps<"button"> & { variant?: Variant }) {
  return <button type="button" className={`${base} ${variants[variant]} ${className}`} {...props} />;
}

export function ButtonLink({ variant = "primary", className = "", ...props }: ComponentProps<typeof Link> & { variant?: Variant }) {
  return <Link className={`${base} ${variants[variant]} ${className}`} {...props} />;
}

/** The bordered white panel every page uses for a titled section. Pass labelledBy with the id of its heading. */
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
      <dt className="text-[0.95rem] text-slate">{label}</dt>
      <dd className="font-mono text-2xl font-medium">{value}</dd>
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
