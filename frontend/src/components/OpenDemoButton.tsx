"use client";
import { useRouter } from "next/navigation";
import { useState, type ComponentProps } from "react";
import { Button, Spinner } from "@/components/ui";
import { ApiError, seedDemo } from "@/lib/api";
import { useI18n } from "@/lib/i18n";

/** Opens the made-up patient. On failure, onFail gets a message to show; without it, the demo page explains. */
export function OpenDemoButton({ children, onFail, ...props }: ComponentProps<typeof Button> & { onFail?: (msg: string) => void }) {
  const { t } = useI18n();
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  async function open() {
    setBusy(true);
    onFail?.("");
    try {
      // The server reuses the existing synthetic patient if there is one. Ids are opaque strings.
      const { patient_id } = await seedDemo();
      router.push(`/patients/${encodeURIComponent(String(patient_id))}`);
    } catch (err) {
      setBusy(false);
      if (onFail) onFail(err instanceof ApiError ? err.message : t("demo.failHelp"));
      else router.push("/demo");
    }
  }
  return (
    <>
      <Button {...props} onClick={open} disabled={busy}>
        {children}
      </Button>
      {busy ? <Spinner label={t("demo.loading")} /> : null}
    </>
  );
}
