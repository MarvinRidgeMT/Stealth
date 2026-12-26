"use client";
import { LANGS, useI18n } from "@/lib/i18n";

/** Language for exam instructions (on screen and spoken). Saved on this device. */
export function LanguageSwitcher() {
  const { lang, setLang, t } = useI18n();
  return (
    <label className="inline-flex min-h-11 items-center gap-2 text-[0.95rem] font-semibold text-slate">
      <span className="sr-only sm:not-sr-only">{t("lang.label")}</span>
      <select
        value={lang}
        onChange={(e) => setLang(e.target.value as typeof lang)}
        className="min-h-11 rounded-lg border-2 border-line bg-card px-2 font-semibold text-ink"
      >
        {LANGS.map((l) => (
          <option key={l.code} value={l.code} lang={l.code}>
            {l.name}
          </option>
        ))}
      </select>
    </label>
  );
}
