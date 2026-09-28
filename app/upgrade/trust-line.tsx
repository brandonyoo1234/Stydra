import Link from "next/link";
import { TRUST_LINK, TRUST_TEXT } from "./tap-sizes";

/**
 * The payment-trust sentence under each buy button, with its two holes —
 * `{terms}` and `{privacy}` — drawn as links in the reader's own word order.
 * The page splits the sentence where it asks for it, `t(...).split(...)`,
 * because that is the line tests/i18n-vars and tests/plan-quota read to know
 * the holes are filled; this draws the pieces.
 *
 * Each link is padded to 44px tall (TRUST_LINK), and its words sit in a span
 * lifted above that padding (TRUST_TEXT). The lift is what keeps the padding
 * honest: the sentence wraps, and in German or French at 320 wide Terms ends
 * one line and Privacy starts the next, right under it. Padding does not open
 * a line, so Privacy's 15px reached up over Terms' words, and being later in
 * the page it was painted — and hit — on top: a tap on "Nutzungsbedingungen"
 * opened the Privacy Policy. With the words lifted, a tap on either link's
 * words opens that link wherever the lines break, and the padding only answers
 * where there are no words of another link.
 */
export function TrustLine({ parts, terms, privacy, color }: {
  /** The sentence split on its holes, keeping them: `/(\{terms\}|\{privacy\})/`. */
  parts: string[];
  terms: string;
  privacy: string;
  color: string;
}) {
  return parts.map((part, i) =>
    part === "{terms}" ? (
      <Link key={i} href="/terms" className={TRUST_LINK} style={{ color }}><span className={TRUST_TEXT}>{terms}</span></Link>
    ) : part === "{privacy}" ? (
      <Link key={i} href="/privacy" className={TRUST_LINK} style={{ color }}><span className={TRUST_TEXT}>{privacy}</span></Link>
    ) : (
      <span key={i}>{part}</span>
    ),
  );
}
