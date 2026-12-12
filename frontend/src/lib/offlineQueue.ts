"use client";
import { openDB, type DBSchema, type IDBPDatabase } from "idb";
import type { SessionBody } from "./api";
import { claim, newClientId, withClientId } from "./queueClaim";

/**
 * Sessions saved while offline. Holds measurements only (features + downsampled series), never video or audio.
 * Each item has a clientId (uuid). It is sent as the session's client_id, so the server stores one session per
 * clientId even when a response is lost and the item is sent again (review N5). Locally it also stops two tabs
 * (or two flushes) sending the same item: a cross-tab lock (navigator.locks) plus an in-flight claim written
 * atomically in IndexedDB before each POST.
 */
type Queued = { id?: number; clientId: string; patientId: string | null; body: SessionBody; queuedAt: string; inflightAt?: number; inflightBy?: string };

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
  const body = withClientId(item.body); // keeps the client_id of the failed direct save, if it had one
  await (await db()).add("sessions", { ...item, body, clientId: body.client_id, queuedAt: new Date().toISOString() });
  notify();
}

export async function queuedCount(): Promise<number> {
  try {
    return await (await db()).count("sessions");
  } catch {
    return 0;
  }
}

const TAB_ID = newClientId();
let flushing = false;

/** Atomically claims a queued item for this tab. Returns it, or null if it is gone or another tab is sending it. */
async function claimItem(d: IDBPDatabase<QueueDB>, key: number): Promise<Queued | null> {
  const tx = d.transaction("sessions", "readwrite");
  const cur = await tx.store.get(key);
  const claimed = cur ? claim({ ...cur, clientId: cur.clientId ?? `legacy-${key}` }, Date.now(), TAB_ID) : null;
  if (claimed) await tx.store.put(claimed);
  await tx.done;
  return claimed;
}

async function release(d: IDBPDatabase<QueueDB>, key: number) {
  const tx = d.transaction("sessions", "readwrite");
  const cur = await tx.store.get(key);
  if (cur && cur.inflightBy === TAB_ID) await tx.store.put({ ...cur, inflightAt: undefined, inflightBy: undefined });
  await tx.done;
}

type Post = (patientId: string | null, body: SessionBody, clientId: string) => Promise<"sent" | "drop" | "retry">;

async function flushOnce(post: Post) {
  const d = await db();
  const keys = await d.getAllKeys("sessions");
  for (const key of keys) {
    const it = await claimItem(d, key);
    if (!it) continue; // already sent, or another tab has it
    const r = await post(it.patientId, it.body, it.clientId);
    if (r === "retry") {
      await release(d, key);
      break;
    }
    if (r === "drop") console.warn("MotorPrint: the server rejected a queued session; it was removed.");
    await d.delete("sessions", key);
  }
}

/** Sends queued sessions in order, one tab at a time. Stops at the first one that still can't reach the server. */
export async function flushQueue(post: Post) {
  if (flushing) return;
  flushing = true;
  try {
    const locks = typeof navigator !== "undefined" ? (navigator as Navigator & { locks?: LockManager }).locks : undefined;
    if (locks?.request) {
      // ifAvailable: if another tab is flushing, skip; it will send everything.
      await locks.request("motorprint-offline-flush", { ifAvailable: true }, async (lock) => {
        if (lock) await flushOnce(post);
      });
    } else {
      await flushOnce(post);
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
