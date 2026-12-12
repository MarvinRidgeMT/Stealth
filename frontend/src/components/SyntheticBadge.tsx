import { SYNTHETIC_LABEL } from "@motorprint/core";

export function SyntheticBadge() {
  return (
    <span lang="en" className="inline-flex w-fit items-center gap-2 self-start rounded-full border border-signal bg-signal-soft px-3 py-1 text-sm font-semibold text-ink">
      <svg aria-hidden="true" viewBox="0 0 12 12" className="h-3 w-3">
        <path d="M1 6h2l1.5-4 3 8L9 6h2" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" />
      </svg>
      {SYNTHETIC_LABEL}
    </span>
  );
}
