"use client";
import { DISCLAIMER } from "@motorprint/core";
import { useI18n } from "@/lib/i18n";

/**
 * The product disclaimer. The exact English wording is always shown (marked lang="en"); in Spanish or Hindi a
 * translation follows it. `text` lets a page show the server's copy (same wording) when it has one.
 */
export function Disclaimer({ tone = "light", text }: { tone?: "light" | "dark"; text?: string }) {
  const { lang, t } = useI18n();
  return (
    <div
      role="note"
      className={
        tone === "dark"
          ? "flex flex-col gap-1 rounded-[var(--radius-control)] border border-white/20 px-4 py-3 text-[0.95rem] text-white/85"
          : "flex flex-col gap-1 rounded-[var(--radius-control)] border border-line bg-card px-4 py-3 text-[0.95rem] text-slate"
      }
    >
      <p lang="en">{text || DISCLAIMER}</p>
      {lang !== "en" ? <p lang={lang}>{t("disclaimer")}</p> : null}
    </div>
  );
}
