import { DISCLAIMER } from "@motorprint/core";

/** The product disclaimer. `text` lets a page show the server's copy (same wording) when it has one. */
export function Disclaimer({ tone = "light", text }: { tone?: "light" | "dark"; text?: string }) {
  return (
    <p
      role="note"
      className={
        tone === "dark"
          ? "rounded-[var(--radius-control)] border border-white/20 px-4 py-3 text-[0.95rem] text-white/85"
          : "rounded-[var(--radius-control)] border border-line bg-card px-4 py-3 text-[0.95rem] text-slate"
      }
    >
      {text || DISCLAIMER}
    </p>
  );
}
