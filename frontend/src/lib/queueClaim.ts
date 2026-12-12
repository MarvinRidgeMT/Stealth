/** Pure helpers for the offline queue's duplicate protection (kept free of IndexedDB so they can be unit-tested). */

/** A claim older than this is treated as abandoned (the tab closed or crashed mid-send). */
export const CLAIM_TTL_MS = 60_000;

export type Claimable = { clientId: string; inflightAt?: number; inflightBy?: string };

export function newClientId(): string {
  const c = (globalThis as { crypto?: Crypto }).crypto;
  if (c?.randomUUID) return c.randomUUID();
  const b = new Uint8Array(16);
  if (c?.getRandomValues) c.getRandomValues(b);
  else for (let i = 0; i < 16; i++) b[i] = Math.floor(Math.random() * 256);
  b[6] = (b[6] & 0x0f) | 0x40;
  b[8] = (b[8] & 0x3f) | 0x80;
  const h = [...b].map((x) => x.toString(16).padStart(2, "0")).join("");
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20)}`;
}

/** Marks an item as being sent by `owner`. Returns the claimed copy, or null if another sender holds a fresh claim. */
export function claim<T extends Claimable>(item: T, now: number, owner: string): T | null {
  if (item.inflightAt != null && item.inflightBy !== owner && now - item.inflightAt < CLAIM_TTL_MS) return null;
  return { ...item, inflightAt: now, inflightBy: owner };
}

/**
 * Adds the server idempotency key `client_id` (review N5): the backend stores one session per patient and
 * client_id, so resending after a lost response returns the stored session instead of a duplicate.
 * Keeps a key that is already there; otherwise uses `clientId` (the queued item's id) or a new uuid.
 */
export function withClientId<T extends { client_id?: string }>(body: T, clientId?: string): T & { client_id: string } {
  return { ...body, client_id: body.client_id ?? clientId ?? newClientId() };
}
