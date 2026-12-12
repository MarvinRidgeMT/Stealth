"use client";
import { useCallback, useEffect, useState } from "react";
import { Alert, Button, ButtonLink, Card, Spinner } from "@/components/ui";
import { addDose, ApiError, listDoses, type Dose } from "@/lib/api";
import { fmt } from "@/lib/format";
import { useI18n } from "@/lib/i18n";

const LABEL_ID = "dose-label";
const TIME_ID = "dose-time";

function localInputValue(d: Date) {
  const p = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}T${p(d.getHours())}:${p(d.getMinutes())}`;
}
const clock = (d: Date) => d.toLocaleTimeString(undefined, { hour: "numeric", minute: "2-digit" });

/** Medication log: a one-tap "I took it now" button, a manual time, and the recent list. Times only, no advice. */
export function DoseLog({ patientId, onLogged, readOnly = false }: { patientId: string; onLogged?: () => void; readOnly?: boolean }) {
  const { t } = useI18n();
  const [doses, setDoses] = useState<Dose[] | null>(null);
  const [loadErr, setLoadErr] = useState("");
  const [label, setLabel] = useState("");
  const [time, setTime] = useState("");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const [logged, setLogged] = useState<Date | null>(null);

  const load = useCallback(async () => {
    setLoadErr("");
    try {
      const d = await listDoses(patientId);
      setDoses([...d].sort((a, b) => new Date(b.taken_at).getTime() - new Date(a.taken_at).getTime()));
    } catch (e) {
      setLoadErr(e instanceof ApiError ? e.message : t("dose.loadFail"));
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps -- t only changes the fallback text
  }, [patientId]);
  useEffect(() => {
    void load();
    setTime(localInputValue(new Date()));
  }, [load]);

  async function log(when: Date) {
    setBusy(true);
    setErr("");
    try {
      await addDose(patientId, when.toISOString(), label.trim() || undefined);
      setLogged(when);
      await load();
      onLogged?.();
    } catch (e) {
      setErr(e instanceof ApiError ? e.message : t("dose.notLogged"));
    } finally {
      setBusy(false);
    }
  }

  return (
    <Card labelledBy="dose-title" className="flex flex-col gap-4">
      <h2 id="dose-title" className="text-xl font-bold">
        {t("dose.title")}
      </h2>
      <p className="text-slate">{t("dose.lead")}</p>

      {readOnly ? null : (
      <div className="grid gap-4 md:grid-cols-[1fr_1.4fr]">
        <div className="flex flex-col gap-3">
          <label htmlFor={LABEL_ID} className="font-semibold">
            {t("dose.name")} <span className="font-normal text-slate">{t("dose.optional")}</span>
          </label>
          <input
            id={LABEL_ID}
            value={label}
            maxLength={80}
            onChange={(e) => setLabel(e.target.value)}
            className="min-h-12 rounded-[var(--radius-control)] border-2 border-line bg-card px-3 text-ink"
            autoComplete="off"
          />
          <Button onClick={() => log(new Date())} disabled={busy} className="w-full">
            {t("dose.now")}
          </Button>
        </div>
        <form
          className="flex flex-col gap-3"
          onSubmit={(e) => {
            e.preventDefault();
            const d = new Date(time);
            if (Number.isNaN(d.getTime())) return setErr(t("dose.enterTime"));
            void log(d);
          }}
        >
          <label htmlFor={TIME_ID} className="font-semibold">
            {t("dose.orTime")}
          </label>
          <input
            id={TIME_ID}
            type="datetime-local"
            required
            value={time}
            max={localInputValue(new Date(Date.now() + 60_000))}
            onChange={(e) => setTime(e.target.value)}
            className="min-h-12 rounded-[var(--radius-control)] border-2 border-line bg-card px-3 text-ink"
          />
          <Button type="submit" variant="secondary" disabled={busy}>
            {t("dose.logTime")}
          </Button>
        </form>
      </div>
      )}

      <div aria-live="polite" className="flex flex-col gap-3">
        {busy ? <Spinner label={t("dose.logging")} /> : null}
        {err ? <Alert title={t("dose.notLogged")}>{err}</Alert> : null}
        {logged && !busy && !err ? (
          <div className="flex flex-col gap-3 rounded-[var(--radius-control)] bg-mist px-4 py-3">
            <p className="font-semibold">{t("dose.logged", { when: fmt.dateTime(logged.toISOString()) })}</p>
            <p>
              {t("dose.reminder", {
                a: clock(new Date(logged.getTime() + 3600_000)),
                b: clock(new Date(logged.getTime() + 7200_000)),
                c: clock(new Date(logged.getTime() + 10800_000)),
              })}
            </p>
            <ButtonLink href="/test" variant="secondary" className="self-start">
              {t("dose.quick")}
            </ButtonLink>
          </div>
        ) : null}
      </div>

      <div className="flex flex-col gap-2">
        <h3 className="font-bold">{t("dose.recent")}</h3>
        {loadErr ? (
          <Alert title={t("dose.loadFail")} action={<Button onClick={load}>{t("common.tryAgain")}</Button>}>
            {loadErr}
          </Alert>
        ) : doses === null ? (
          <Spinner label={t("dose.loading")} />
        ) : doses.length === 0 ? (
          <p className="text-slate">{t("dose.none")}</p>
        ) : (
          <ul className="divide-y divide-line rounded-[var(--radius-control)] border border-line">
            {doses.slice(0, 6).map((d) => (
              <li key={d.id} className="flex justify-between gap-3 px-4 py-2">
                <span>{fmt.dateTime(d.taken_at)}</span>
                <span className="text-slate">{d.label || t("dose.medication")}</span>
              </li>
            ))}
          </ul>
        )}
      </div>
    </Card>
  );
}
