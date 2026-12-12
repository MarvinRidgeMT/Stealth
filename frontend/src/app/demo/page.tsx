"use client";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { Disclaimer } from "@/components/Disclaimer";
import { SyntheticBadge } from "@/components/SyntheticBadge";
import { Alert, Button, Spinner } from "@/components/ui";
import { ApiError, seedDemo } from "@/lib/api";
import { useI18n } from "@/lib/i18n";

export default function DemoPage() {
  const { t } = useI18n();
  const router = useRouter();
  const [state, setState] = useState<"idle" | "loading" | "error">("idle");
  const [msg, setMsg] = useState("");

  async function open() {
    setState("loading");
    try {
      // The server reuses the existing synthetic patient if there is one. Ids are opaque strings.
      const { patient_id } = await seedDemo();
      router.push(`/patients/${encodeURIComponent(String(patient_id))}`);
    } catch (err) {
      setMsg(err instanceof ApiError ? err.message : t("demo.failHelp"));
      setState("error");
    }
  }

  return (
    <div className="flex max-w-2xl flex-col gap-6 pt-4">
      <SyntheticBadge />
      <h1 className="text-3xl font-extrabold sm:text-4xl">{t("demo.title")}</h1>
      <p className="text-lg text-slate">{t("demo.lead")}</p>
      <div className="flex flex-wrap items-center gap-4">
        <Button onClick={open} disabled={state === "loading"}>
          {t("demo.open")}
        </Button>
        {state === "loading" ? <Spinner label={t("demo.loading")} /> : null}
      </div>
      {state === "error" ? (
        <Alert title={t("demo.fail")} action={<Button onClick={open}>{t("common.tryAgain")}</Button>}>
          {msg}
        </Alert>
      ) : null}
      <Disclaimer />
    </div>
  );
}
