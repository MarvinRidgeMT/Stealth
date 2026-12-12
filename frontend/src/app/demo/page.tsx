"use client";
import { SYNTHETIC_LABEL } from "@motorprint/core";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { Disclaimer } from "@/components/Disclaimer";
import { SyntheticBadge } from "@/components/SyntheticBadge";
import { Alert, Button, Spinner } from "@/components/ui";
import { ApiError, seedDemo } from "@/lib/api";

export default function DemoPage() {
  const router = useRouter();
  const [state, setState] = useState<"idle" | "loading" | "error">("idle");
  const [msg, setMsg] = useState("");

  async function open() {
    setState("loading");
    try {
      const { patient_id } = await seedDemo();
      router.push(`/patients/${encodeURIComponent(String(patient_id))}`);
    } catch (err) {
      setMsg(err instanceof ApiError ? err.message : "The demo patient couldn't be created.");
      setState("error");
    }
  }

  return (
    <div className="flex max-w-2xl flex-col gap-6 pt-4">
      <SyntheticBadge />
      <h1 className="text-3xl font-extrabold sm:text-4xl">Demo patient</h1>
      <p className="text-lg text-slate">
        See what two weeks of MotorPrint checks look like for a made-up person with Parkinson&apos;s, including medication
        times and quick checks. Every number on the demo record is {SYNTHETIC_LABEL.toLowerCase()}, not a real person.
      </p>
      <div className="flex flex-wrap items-center gap-4">
        <Button onClick={open} disabled={state === "loading"}>
          Create demo patient
        </Button>
        {state === "loading" ? <Spinner label="Creating the demo patient…" /> : null}
      </div>
      {state === "error" ? (
        <Alert title="The demo patient wasn't created." action={<Button onClick={open}>Try again</Button>}>
          {msg}
        </Alert>
      ) : null}
      <Disclaimer />
    </div>
  );
}
