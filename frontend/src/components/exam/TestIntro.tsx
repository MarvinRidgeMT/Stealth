"use client";
import { useI18n } from "@/lib/i18n";

export function TestIntro() {
  const { t } = useI18n();
  return (
    <div className="flex max-w-2xl flex-col gap-2">
      <h1 className="text-3xl font-extrabold sm:text-4xl">{t("test.title")}</h1>
      <p className="text-lg text-slate">{t("test.lead")}</p>
    </div>
  );
}
