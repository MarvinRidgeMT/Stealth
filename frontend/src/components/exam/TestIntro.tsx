"use client";
import { PageHead } from "@/components/ui";
import { useI18n } from "@/lib/i18n";

export function TestIntro() {
  const { t } = useI18n();
  return <PageHead title={t("test.title")} lead={t("test.lead")} />;
}
