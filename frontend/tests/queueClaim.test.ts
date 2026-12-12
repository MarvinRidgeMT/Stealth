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
