"use client";
import { openDB, type DBSchema, type IDBPDatabase } from "idb";
import type { SessionBody } from "./api";

/** Sessions saved while offline. Holds measurements only (features + downsampled series), never video or audio. */
type Queued = { id?: number; patientId: string | null; body: SessionBody; queuedAt: string };

interface QueueDB extends DBSchema {
  sessions: { key: number; value: Queued };
}

let dbp: Promise<IDBPDatabase<QueueDB>> | null = null;
function db() {
  dbp ??= openDB<QueueDB>("motorprint-offline", 1, {
    upgrade(d) {
      d.createObjectStore("sessions", { keyPath: "id", autoIncrement: true });
    },
  });
  return dbp;
}

export async function enqueueSession(item: { patientId: string | null; body: SessionBody }) {
  await (await db()).add("sessions", { ...item, queuedAt: new Date().toISOString() });
  notify();
}

export async function queuedCount(): Promise<number> {
  try {
    return await (await db()).count("sessions");
  } catch {
    return 0;
  }
}

let flushing = false;
/** Sends queued sessions in order. Stops at the first one that still can't reach the server. */
export async function flushQueue(post: (patientId: string | null, body: SessionBody) => Promise<"sent" | "drop" | "retry">) {
  if (flushing) return;
  flushing = true;
  try {
    const d = await db();
    const items = await d.getAll("sessions");
    for (const it of items) {
      const r = await post(it.patientId, it.body);
      if (r === "retry") break;
      if (r === "drop") console.warn("MotorPrint: the server rejected a queued session; it was removed.");
      await d.delete("sessions", it.id!);
    }
  } catch (err) {
    console.warn("MotorPrint: offline queue unavailable", err);
  } finally {
    flushing = false;
    notify();
  }
}

const EVT = "motorprint:queue";
function notify() {
  if (typeof window !== "undefined") window.dispatchEvent(new Event(EVT));
}
export function onQueueChange(cb: () => void) {
  window.addEventListener(EVT, cb);
  return () => window.removeEventListener(EVT, cb);
}
