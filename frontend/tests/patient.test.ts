import { test } from "node:test";
import assert from "node:assert/strict";
import { resolvePatient, type PatientDeps } from "../src/lib/patientResolve.ts";

function deps(over: Partial<PatientDeps> & { stored?: string | null; patients?: Record<string, { synthetic?: boolean }> }) {
  let stored = over.stored ?? null;
  const patients = over.patients ?? {};
  let n = 0;
  const log: string[] = [];
  const d: PatientDeps = {
    getStored: () => stored,
    setStored: (id) => { stored = id; log.push(`set:${id}`); },
    clearStored: () => { stored = null; log.push("clear"); },
    fetchPatient: async (id) => {
      log.push(`get:${id}`);
      if (!(id in patients)) return { status: 404 };
      return { status: 200, patient: { id, ...patients[id] } };
    },
    createPatient: async () => { const id = `new${++n}`; patients[id] = {}; log.push(`create:${id}`); return id; },
    ...over,
  };
  return { d, log, stored: () => stored };
}

test("valid stored id is kept", async () => {
  const { d, stored } = deps({ stored: "abc", patients: { abc: {} } });
  assert.equal(await resolvePatient(d), "abc");
  assert.equal(stored(), "abc");
});

test("stale stored id (404) is replaced with a new patient", async () => {
  const { d, log, stored } = deps({ stored: "gone" });
  assert.equal(await resolvePatient(d), "new1");
  assert.deepEqual(log, ["get:gone", "clear", "create:new1", "set:new1"]);
  assert.equal(stored(), "new1");
});

test("stored id pointing at a synthetic patient is never used", async () => {
  const { d } = deps({ stored: "demo", patients: { demo: { synthetic: true } } });
  assert.equal(await resolvePatient(d), "new1");
});

test("offline (network error) keeps the stored id", async () => {
  const { d } = deps({ stored: "abc", fetchPatient: async () => ({ status: undefined }) });
  assert.equal(await resolvePatient(d), "abc");
});

test("ids are opaque strings", async () => {
  const { d } = deps({ stored: "007", patients: { "007": {} } });
  assert.equal(await resolvePatient(d), "007");
});
