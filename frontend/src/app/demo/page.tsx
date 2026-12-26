"use client";
import { useState } from "react";
import { Disclaimer } from "@/components/Disclaimer";
import { OpenDemoButton } from "@/components/OpenDemoButton";
import { SyntheticBadge } from "@/components/SyntheticBadge";
import { Alert, PageHead } from "@/components/ui";
import { useI18n } from "@/lib/i18n";

export default function DemoPage() {
  const { t } = useI18n();
  const [msg, setMsg] = useState("");
  return (
    <div className="flex max-w-3xl flex-col gap-6">
      <PageHead title={t("demo.title")} lead={t("demo.lead")}>
        <SyntheticBadge />
      </PageHead>
      <div className="flex flex-wrap items-center gap-4">
        <OpenDemoButton onFail={setMsg}>{t("demo.open")}</OpenDemoButton>
      </div>
      {msg ? <Alert title={t("demo.fail")}>{msg}</Alert> : null}
      <Disclaimer />
    </div>
  );
}
