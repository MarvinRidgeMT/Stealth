"use client";
import { useEffect, useState } from "react";
import { postQueuedSession } from "@/lib/api";
import { flushQueue, onQueueChange, queuedCount } from "@/lib/offlineQueue";

/** Registers the service worker, resends checks saved while offline, and says when some are waiting. */
export function OfflineSync() {
  const [waiting, setWaiting] = useState(0);
  const [online, setOnline] = useState(true);

  useEffect(() => {
    if ("serviceWorker" in navigator && process.env.NODE_ENV === "production") {
      navigator.serviceWorker.register("/sw.js").catch((err) => console.warn("Service worker not registered", err));
    }
    const refresh = () => void queuedCount().then(setWaiting);
    const flush = () => void flushQueue(postQueuedSession).then(refresh);
    const up = () => {
      setOnline(true);
      flush();
    };
    const down = () => setOnline(false);
    setOnline(navigator.onLine);
    flush();
    window.addEventListener("online", up);
    window.addEventListener("offline", down);
    const off = onQueueChange(refresh);
    return () => {
      window.removeEventListener("online", up);
      window.removeEventListener("offline", down);
      off();
    };
  }, []);

  if (online && waiting === 0) return null;
  return (
    <p role="status" className="mx-auto mb-2 w-full max-w-6xl px-4 sm:px-6">
      <span className="block rounded-[var(--radius-control)] border-l-4 border-signal bg-signal-soft px-4 py-2 text-[0.95rem] text-ink">
        {!online ? "You are offline. Tests still work on this device. " : ""}
        {waiting > 0
          ? `${waiting} saved ${waiting === 1 ? "check is" : "checks are"} waiting to be sent. ${online ? "Sending now." : "They will be sent when you are back online."}`
          : ""}
      </span>
    </p>
  );
}
