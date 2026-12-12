import type { Analysis } from "@motorprint/core";

export const API_BASE = (process.env.NEXT_PUBLIC_API_URL ?? "http://localhost:8000").replace(/\/$/, "");
const PATIENT_KEY = "motorprint.patientId";

export class ApiError extends Error {
  constructor(message: string, readonly status?: number) {
    super(message);
  }
}

const UNREACHABLE =
  "Couldn't reach the MotorPrint server. Check that it is running, then try again.";

async function request<T>(path: string, init?: RequestInit): Promise<T> {
  let res: Response;
  try {
    res = await fetch(`${API_BASE}${path}`, {
      ...init,
      headers: { "Content-Type": "application/json", ...(init?.headers ?? {}) },
    });
  } catch {
    throw new ApiError(UNREACHABLE);
  }
  if (!res.ok) {
    let detail = "";
    try {
      const body = await res.json();
      detail = typeof body?.detail === "string" ? body.detail : "";
    } catch {
      /* body was not JSON */
    }
    throw new ApiError(
      res.status === 404 ? "That record was not found." : detail || `The server answered with an error (${res.status}).`,
      res.status,
    );
  }
  return (await res.json()) as T;
}

export type Patient = {
  id: string | number;
  display_name?: string;
  condition?: string;
  synthetic?: boolean;
};

export type Session = {
  id: string | number;
  kind?: "full" | "quick";
  recorded_at: string;
  analyses: Analysis[];
  synthetic?: boolean;
};

export function getStoredPatientId(): string | null {
  if (typeof window === "undefined") return null;
  try {
    return window.localStorage.getItem(PATIENT_KEY);
  } catch {
    return null;
  }
}

function storePatientId(id: string) {
  try {
    window.localStorage.setItem(PATIENT_KEY, id);
  } catch {
    /* private mode: keep going without persistence */
  }
}

export async function ensurePatient(): Promise<string> {
  const existing = getStoredPatientId();
  if (existing) return existing;
  const p = await request<Patient>("/api/patients", {
    method: "POST",
    body: JSON.stringify({ display_name: "My record", condition: "other" }),
  });
  const id = String(p.id);
  storePatientId(id);
  return id;
}

/** Uploads only the computed Analysis (features + downsampled series). Never video or audio. */
export async function saveSession(analysis: Analysis, kind: "full" | "quick"): Promise<{ patientId: string; session: Session }> {
  const patientId = await ensurePatient();
  const session = await request<Session>(`/api/patients/${encodeURIComponent(patientId)}/sessions`, {
    method: "POST",
    body: JSON.stringify({ kind, recorded_at: new Date().toISOString(), analyses: [analysis] }),
  });
  return { patientId, session };
}

export function getPatient(id: string) {
  return request<Patient>(`/api/patients/${encodeURIComponent(id)}`);
}

export function listSessions(id: string) {
  return request<Session[]>(`/api/patients/${encodeURIComponent(id)}/sessions`);
}

export function seedDemo() {
  return request<{ patient_id: string | number }>("/api/demo/seed", { method: "POST" });
}
