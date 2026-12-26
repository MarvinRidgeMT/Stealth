"use client";
import { PageHead } from "@/components/ui";
import { useI18n } from "@/lib/i18n";

export function ExamIntro() {
  const { t } = useI18n();
  return <PageHead title={t("exam.title")} lead={t("exam.lead")} />;
}
