import { test } from "node:test";
import assert from "node:assert/strict";
import { claim, newClientId, CLAIM_TTL_MS } from "../src/lib/queueClaim.ts";

test("clientId is a uuid-like string and unique", () => {
  const a = newClientId();
  const b = newClientId();
  assert.match(a, /^[0-9a-f-]{36}$/);
  assert.notEqual(a, b);
});

test("an unclaimed item can be claimed once; a second claimer is refused", () => {
  const item = { clientId: "x" } as { clientId: string; inflightAt?: number; inflightBy?: string };
  const first = claim(item, 1000, "tab-a");
  assert.ok(first);
  assert.equal(first!.inflightBy, "tab-a");
  assert.equal(claim(first!, 1500, "tab-b"), null);
});

test("a stale claim (tab closed mid-send) can be taken over", () => {
  const item = { clientId: "x", inflightAt: 1000, inflightBy: "tab-a" };
  assert.ok(claim(item, 1000 + CLAIM_TTL_MS + 1, "tab-b"));
});

test("withClientId adds a server idempotency key once and keeps an existing one (review N5)", async () => {
  const { withClientId } = await import("../src/lib/queueClaim.ts");
  const body = { kind: "quick", analyses: [] as unknown[] };
  const a = withClientId(body);
  assert.match(a.client_id, /^[0-9a-f-]{36}$/);
  assert.equal(withClientId(a).client_id, a.client_id, "a retry reuses the same key");
  assert.equal(withClientId(body, "fixed-id").client_id, "fixed-id", "the queued item's clientId is used");
  assert.equal(withClientId({ ...body, client_id: "kept" }, "other").client_id, "kept");
  assert.equal((body as { client_id?: string }).client_id, undefined, "input is not mutated");
});
