/**
 * An address cut in two for a one-line row that may not fit: the part before
 * the last "@", and the "@domain" that tells a school account from a personal
 * one. /continue's "as whom" row draws them in two spans so a narrow phone
 * ellipsizes the name and keeps the domain whole, where cutting the line at
 * its end took the domain first.
 *
 * `null` when there is nothing to keep apart (no "@", or nothing on one side
 * of it): the row then draws the address as one piece, as before.
 */
export function splitAddress(email: string): { local: string; domain: string } | null {
  const at = email.lastIndexOf("@");
  if (at <= 0 || at === email.length - 1) return null;
  return { local: email.slice(0, at), domain: email.slice(at) };
}
