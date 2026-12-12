/**
 * Which patient record this device saves into. Pure logic with injected I/O so it can be unit-tested.
 * Patient ids are opaque strings: never parsed as numbers.
 *
 * - A stored id is re-checked with GET /api/patients/{id} once per page load.
 * - 404 (record reset or deleted) or a synthetic (demo) patient: the stored id is cleared and a new record is made.
 *   Real checks are never saved into the synthetic demo patient.
 * - No answer (offline): the stored id is kept, so checks can be queued for it.
 */
export type PatientDeps = {
  getStored: () => string | null;
  setStored: (id: string) => void;
  clearStored: () => void;
  fetchPatient: (id: string) => Promise<{ status: number | undefined; patient?: { id: string | number; synthetic?: boolean } }>;
  createPatient: () => Promise<string>;
};

export async function resolvePatient(d: PatientDeps, opts: { forceNew?: boolean; skipCheck?: boolean } = {}): Promise<string> {
  const stored = opts.forceNew ? null : d.getStored();
  if (opts.forceNew) d.clearStored();
  if (stored) {
    if (opts.skipCheck) return stored;
    const r = await d.fetchPatient(stored);
    if (r.status === undefined) return stored; // offline: keep it
    if (r.status === 200 && r.patient && !r.patient.synthetic) return stored;
    if (r.status === 404 || r.patient?.synthetic) d.clearStored();
    else if (r.status >= 500) return stored; // server trouble: don't throw the record away
    else d.clearStored();
  }
  const id = String(await d.createPatient());
  d.setStored(id);
  return id;
}
