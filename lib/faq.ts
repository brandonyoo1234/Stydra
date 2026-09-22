/**
 * The landing page's FAQ, as one list.
 *
 * It was two. `app/page.tsx` built the FAQPage structured data by mapping over
 * `[1, 2, 3, 4, 5]` and reading `en.landing.faq.q1…q5`; `app/landing-page.tsx`
 * built the list a visitor sees by writing `t("landing.faq.q1")` five more
 * times. Nothing held them together, and the two enumerations are in different
 * files that change for different reasons — a sixth question is added to the
 * dictionary and to the page you can see, and the markup Google reads still
 * describes five.
 *
 * That mismatch is not cosmetic. Google's FAQPage policy is that the markup has
 * to be the content on the page; markup that isn't loses the rich result, and
 * the docblock on `app/page.tsx` has said so since the structured data was
 * added. The three use-case pages already got this right — `jsonLdForUseCase`
 * in `components/UseCasePage.tsx` maps over the same `faqs` array the page
 * renders — so this is the landing page joining them.
 *
 * The run is read off the dictionary rather than written down anywhere: a
 * `q<n>` with a matching `a<n>` is an entry, in numeric order. Adding a sixth
 * question is adding `q6`/`a6` to the ten dictionaries, and both surfaces grow
 * a sixth entry without either file being touched. An unpaired one is dropped
 * here and reported by `tests/faq.test.ts`, because half an FAQ entry is worse
 * on both surfaces than none.
 */
import en from "./i18n/dictionaries/en";

export type FaqEntry = {
  /** The number the dictionary keys carry: `q3`/`a3` are entry 3. */
  n: number;
  /** Dotted keys, for the surface that renders in the reader's language. */
  qKey: string;
  aKey: string;
  /** The English words, for the markup a crawler reads. Crawlers see the
   *  English render — the locale switch is client-side — so English is what
   *  the structured data has to agree with. */
  q: string;
  a: string;
};

function entries(): FaqEntry[] {
  const faq: Record<string, string> = en.landing.faq;
  const out: FaqEntry[] = [];
  for (const [key, question] of Object.entries(faq)) {
    const digits = /^q(\d+)$/.exec(key)?.[1];
    if (!digits) continue;
    const answer = faq[`a${digits}`];
    if (answer === undefined) continue;
    out.push({
      n: Number(digits),
      qKey: `landing.faq.q${digits}`,
      aKey: `landing.faq.a${digits}`,
      q: question,
      a: answer,
    });
  }
  // Insertion order is already numeric, and staying right by accident is how
  // the two lists got away with disagreeing for as long as they did.
  return out.sort((x, y) => x.n - y.n);
}

export const LANDING_FAQ: readonly FaqEntry[] = entries();

/**
 * The entries a paid screen repeats, in the order it shows them.
 *
 * /upgrade answered none of the questions the landing page answers. It is three
 * cards, an anchor line and two small objection lines per button — and the two
 * questions a student actually holds at a payment screen are already written,
 * already translated ten times, and already true: can I get out of this, and do
 * I have to pay at all. Repeating them costs no new copy and no new key.
 *
 * Cancellation first. It is the one worth having: a reader on this page has
 * decided they might pay, and what stops them is not whether the free plan
 * exists. "Is Stydra really free?" follows, because a pricing page that will
 * not say so reads as one that would rather you did not notice.
 *
 * Numbers rather than a second copy of the words, and picked out of
 * LANDING_FAQ rather than out of the dictionary — the whole of tests/faq.test.ts's
 * "nobody has started a second FAQ list" is that every surface walks this one
 * list. Renumbering the dictionary's questions therefore changes which two
 * appear here, which is why tests/faq.test.ts asserts this list is the length
 * it was written to be rather than letting it quietly shrink to one.
 */
const ON_CHECKOUT = [4, 1] as const;

export const CHECKOUT_FAQ: readonly FaqEntry[] = ON_CHECKOUT
  .map((n) => LANDING_FAQ.find((f) => f.n === n))
  .filter((f): f is FaqEntry => f !== undefined);
