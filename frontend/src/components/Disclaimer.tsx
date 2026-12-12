import { DISCLAIMER } from "@motorprint/core";

export function Disclaimer({ tone = "light" }: { tone?: "light" | "dark" }) {
  return (
    <p
      role="note"
      className={
        tone === "dark"
          ? "rounded-[var(--radius-control)] border border-white/20 px-4 py-3 text-[0.95rem] text-white/85"
          : "rounded-[var(--radius-control)] border border-line bg-card px-4 py-3 text-[0.95rem] text-slate"
      }
    >
      {DISCLAIMER}
    </p>
  );
}
