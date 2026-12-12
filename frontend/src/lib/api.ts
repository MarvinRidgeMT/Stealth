import type { Analysis, VoiceAnalysis } from "@motorprint/core";
import { enqueueSession } from "./offlineQueue";
import { newClientId, withClientId } from "./queueClaim";
import { resolvePatient, type PatientDeps } from "./patientResolve";

// Empty = same origin: Next forwards /api/* to the backend (BACKEND_URL, see next.config.ts), so the browser
// never makes a cross-origin call. Set NEXT_PUBLIC_API_URL only to call a backend directly.
export const API_BASE = (process.env.NEXT_PUBLIC_API_URL ?? "").replace(/\/$/, "");
const PATIENT_KEY = "motorprint.patientId";

export class ApiError extends Error {
  constructor(
    message: string,
    readonly status?: number,
    /** Seconds from the Retry-After header (429), when the server sent one. */
    readonly retryAfter?: number,
  ) {
    super(message);
  }
}

const UNREACHABLE =
  "Couldn't reach the MotorPrint server. Check that it is running, then try again.";

export async function request<T>(path: string, init?: RequestInit): Promise<T> {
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
    const ra = Number(res.headers.get("Retry-After"));
    throw new ApiError(
      res.status === 404
        ? "That record was not found."
        : res.status === 413
          ? "This check is too large to send. Try a shorter check."
          : detail || `The server answered with an error (${res.status}).`,
      res.status,
      Number.isFinite(ra) && ra > 0 ? ra : undefined,
    );
  }
  return (await res.json()) as T;
}

/** Patient ids are opaque strings (random); never parse them as numbers. */
export type Patient = {
  id: string;
  display_name?: string;
  condition?: string;
  synthetic?: boolean;
};

export type SessionKind = "full" | "quick" | "retest";

export type Session = {
  id: string;
  kind?: SessionKind;
  recorded_at: string;
  analyses: Analysis[];
  voice?: VoiceAnalysis | null;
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

function clearStoredPatientId() {
  try {
    window.localStorage.removeItem(PATIENT_KEY);
  } catch {
    /* ignore */
  }
}

function storePatientId(id: string) {
  try {
    window.localStorage.setItem(PATIENT_KEY, id);
  } catch {
    /* private mode: keep going without persistence */
  }
}

let checkedThisLoad: string | null = null;

const patientDeps: PatientDeps = {
  getStored: getStoredPatientId,
  setStored: storePatientId,
  clearStored: clearStoredPatientId,
  fetchPatient: async (id) => {
    try {
      const patient = await request<Patient>(`/api/patients/${encodeURIComponent(id)}`);
      return { status: 200, patient };
    } catch (err) {
      return { status: err instanceof ApiError ? err.status : undefined };
    }
  },
  createPatient: async () => {
    const p = await request<Patient>("/api/patients", {
      method: "POST",
      body: JSON.stringify({ display_name: "My record", condition: "other" }),
    });
    return String(p.id);
  },
};

/**
 * The patient record this device saves into. The stored id is re-checked once per page load: if the server
 * answers 404 (record reset or deleted) or the record is the synthetic demo patient, it is replaced by a new one.
 */
export async function ensurePatient(opts: { forceNew?: boolean } = {}): Promise<string> {
  const stored = getStoredPatientId();
  const id = await resolvePatient(patientDeps, { forceNew: opts.forceNew, skipCheck: !opts.forceNew && !!stored && stored === checkedThisLoad });
  checkedThisLoad = id;
  return id;
}

/** 404: the record is gone. 403: the server refused (the synthetic demo patient). Both mean "use a fresh record". */
const wrongRecord = (err: unknown) => err instanceof ApiError && (err.status === 404 || err.status === 403);

async function postSession(body: unknown, patientId?: string | null): Promise<{ patientId: string; session: Session }> {
  let pid = patientId ?? (await ensurePatient());
  const send = (id: string) =>
    request<Session>(`/api/patients/${encodeURIComponent(id)}/sessions`, { method: "POST", body: JSON.stringify(body) });
  try {
    return { patientId: pid, session: await send(pid) };
  } catch (err) {
    if (!wrongRecord(err)) throw err;
    // Stale or synthetic record: start a new one and retry once.
    pid = await ensurePatient({ forceNew: true });
    return { patientId: pid, session: await send(pid) };
  }
}

/** Uploads only the computed Analysis (features + downsampled series). Never video or audio. */
// clientId: keep the same one when retrying the same take, so a save whose response was lost is not stored twice.
export async function saveSession(
  analysis: Analysis,
  kind: "full" | "quick",
  clientId?: string,
): Promise<{ patientId: string; session: Session }> {
  return postSession({ kind, recorded_at: new Date().toISOString(), analyses: [analysis], client_id: clientId || newClientId() });
}

/** client_id: idempotency key (uuid). The server returns the stored session for a repeated client_id (review N5). */
export type SessionBody = { kind: SessionKind; recorded_at: string; analyses: Analysis[]; voice?: VoiceAnalysis; client_id?: string };

/**
 * Saves a full exam: the per-task Analysis objects (features + downsampled landmark-derived series) and the
 * voice features. Never video, never audio. If the server can't be reached, the body is queued on this device
 * (IndexedDB) and sent later by the offline sync.
 */
export async function saveExam(
  body: SessionBody,
): Promise<{ status: "saved"; patientId: string; session: Session } | { status: "queued"; patientId: string | null }> {
  const patientId = getStoredPatientId();
  body = withClientId(body); // the same key goes to the direct save and, if it fails, to the queued copy
  try {
    const r = await postSession(body);
    return { status: "saved", ...r };
  } catch (err) {
    // Only network failures are queued; a server that answered with an error is reported.
    if (err instanceof ApiError && err.status === undefined) {
      await enqueueSession({ patientId, body });
      return { status: "queued", patientId };
    }
    throw err;
  }
}

/** Posts one queued session. Returns "sent", "drop" (server rejected it for good) or "retry" (still offline). */
export async function postQueuedSession(
  patientId: string | null,
  body: SessionBody,
  clientId?: string,
): Promise<"sent" | "drop" | "retry"> {
  try {
    // A queued id may be stale by now; postSession replaces a 404/403 record and retries once.
    // client_id = the queued item's clientId, so a resend after a lost response is not stored twice.
    await postSession(withClientId(body, clientId), patientId);
    return "sent";
  } catch (err) {
    if (err instanceof ApiError && err.status !== undefined && err.status >= 400 && err.status < 500) return "drop";
    return "retry";
  }
}

export function getPatient(id: string) {
  return request<Patient>(`/api/patients/${encodeURIComponent(id)}`);
}

export function listSessions(id: string) {
  return request<Session[]>(`/api/patients/${encodeURIComponent(id)}/sessions`);
}

export function seedDemo() {
  return request<{ patient_id: string }>("/api/demo/seed", { method: "POST" });
}

const pid = (id: string) => `/api/patients/${encodeURIComponent(id)}`;

export type Dose = { id: string | number; patient_id?: string | number; taken_at: string; label: string | null };

export function listDoses(id: string) {
  return request<Dose[]>(`${pid(id)}/doses`);
}

export function addDose(id: string, taken_at: string, label?: string) {
  return request<Dose>(`${pid(id)}/doses`, { method: "POST", body: JSON.stringify({ taken_at, label: label || null }) });
}

export type FeatureStats = Record<string, number>;
export type Change = {
  feature: string;
  hand: "left" | "right" | string;
  delta: number;
  mdc: number;
  exceeds_mdc: boolean;
  direction?: "increase" | "decrease" | string;
  baseline?: number;
  latest?: number;
  z?: number;
  trend_delta?: number;
  better?: boolean;
  latest_hours_since_dose?: number | null;
  n_checks?: number;
};
export type IndexPoint = {
  session_id: string | number; recorded_at: string; kind?: string; index: number;
  hours_since_dose?: number | null; in_window?: boolean; // in_window false = medication timing, never flagged
};
export type Summary = {
  baseline?: Record<string, FeatureStats>;
  mdc?: FeatureStats;
  mdc_source?: string;
  latest?: Record<string, FeatureStats & { recorded_at?: string }>;
  changes: Change[];
  index_series: IndexPoint[];
  index_mdc?: number;
  dose_matching?: { method?: string; window_h?: number | number[]; n_baseline?: number; n_latest?: number; n_excluded?: number; note?: string } | null;
  disclaimer?: string;
  /** Checks left out of the baseline and flags because the camera view wasn't good enough. */
  excluded_quality?: { sessions?: number; analyses?: number } | null;
};

export function getSummary(id: string) {
  return request<Summary>(`${pid(id)}/summary`);
}

export type DoseResponse = {
  points: { session_id?: string | number; hours_since_dose: number; index: number }[];
  curve: { h: number; fit: number; lo: number; hi: number }[];
  time_to_on_h: number | null;
  wearing_off_h: number | null;
  peak_h?: number | null;
  threshold?: number | null;
};

export function getDoseResponse(id: string) {
  return request<DoseResponse>(`${pid(id)}/dose-response`);
}

export type Claim = { text: string; feature: string; value: number | string | boolean | null; verified: boolean; reason?: string; audience?: string };
export type Report = {
  summary_patient: string;
  summary_clinician: string;
  claims: Claim[];
  verified_count: number;
  total_claims: number;
  disclaimer?: string;
  synthetic_label?: string | null;
  generated_by?: string;
};

export function getReport(id: string) {
  return request<Report>(`${pid(id)}/report`);
}

/** Asks the server to rewrite the report with AI (and check it). GET /report never calls the AI. */
export function regenerateReport(id: string) {
  return request<Report>(`${pid(id)}/report/regenerate`, { method: "POST" });
}

export const reportPdfUrl = (id: string) => `${API_BASE}${pid(id)}/report.pdf`;
export const fhirUrl = (id: string) => `${API_BASE}${pid(id)}/fhir`;

export type FpsBucket = { n: number; mae: number; max_abs_err: number };
export type Validation = {
  benchmark?: { cases?: unknown[]; mae?: number; max_abs_err?: number; n?: number; by_fps?: Record<string, FpsBucket>; note?: string; label?: string };
  slowmo?: { status?: string; note?: string; [k: string]: unknown };
  test_retest?: {
    features?: Record<string, { icc?: number; sem?: number; mdc95?: number; mdc?: number; n?: number; [k: string]: unknown }>;
    n_sessions?: number;
    note?: string;
  };
};

export function getValidation() {
  return request<Validation>("/api/validation");
}
