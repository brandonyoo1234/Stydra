import { createHash, timingSafeEqual } from "crypto";

/**
 * Whether a presented credential equals the expected one, in constant time.
 *
 * `===` on a secret returns as soon as a character differs, so how long a
 * wrong guess takes says how much of it was right. `timingSafeEqual` doesn't,
 * but it throws on inputs of different lengths — and checking the length first
 * would leak the length. Both sides are hashed to the same 32 bytes instead,
 * so the comparison is always of equal-length buffers and learns nothing.
 *
 * A missing header is compared like any other wrong value, never
 * short-circuited: the caller's "absent" and "wrong" answers cost the same.
 */
export function sameSecret(presented: string | null | undefined, expected: string): boolean {
  const digest = (value: string) => createHash("sha256").update(value, "utf8").digest();
  return timingSafeEqual(digest(presented ?? ""), digest(expected));
}
