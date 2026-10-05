import Link from "next/link";
import { CopyEmail } from "@/components/CopyEmail";
import { S } from "@/lib/theme-tokens";

/**
 * The legal floor every page that shows a price has to stand on.
 *
 * Nine of the ten landing pages — `/es`, `/fr`, `/pt`, `/de`, `/hi`, `/zh`,
 * `/ja`, `/ko`, `/si` — rendered a live `$7.99` "Get Pro" button and then
 * ended, at components/LocalizedLanding.tsx, in a bare `<nav>` of the other
 * nine languages. No Terms link, no Privacy link, no contact, no `<footer>`
 * element at all. Measured on the live `/si` at 375x812: `hasTermsLink`,
 * `hasPrivacyLink`, `hasFeedbackLink` and `footerEl` all false, under a
 * priced, clickable checkout path.
 *
 * Those nine are the ad surface. GDPR-POSTURE.md limits campaigns to Sri
 * Lanka, India, Brazil, the rest of Latin America and the United States, and
 * four of those five read a translated page rather than `/`.
 *
 * So the four links below are shared rather than written twice: the English
 * footer's "Account & legal" column renders `LegalLinks` and so does the new
 * translated `PublicFooter`, from the same four dictionary keys. All four keys
 * already existed in all ten dictionaries — `landing.footer.privacy`,
 * `landing.footer.terms`, `landing.footer.feedback` and
 * `common.privacyChoices` — so nine pages gained a legal footer at the cost of
 * one new string (`landing.footer.legalEnglish`) and no new translation of
 * anything a lawyer wrote.
 *
 * **What is deliberately not extracted.** The rest of the English footer —
 * the brand block, the Product column's `#how` / `#toolkit` / `#faq` anchors,
 * and the eight English guide links — stays in app/landing-page.tsx. Those
 * anchors do not exist on a translated page (only `#pricing` does), so
 * hoisting them would ship four links to nowhere in nine languages; and the
 * guides sit inside a `locale === "en" && (…)` block that
 * tests/landing-i18n.test.ts counts, on purpose, to stop that exemption
 * swallowing the page. Sharing the half both pages can honestly render beats
 * sharing a shape one of them has to fake.
 */

/** The shape of `t` on both sides: the client page's hook, and `translate`. */
export type FooterT = (key: string, vars?: Record<string, string | number>) => string;

/**
 * `href` as this page should write it.
 *
 * The translated pages hand in the mapper that appends `?lang=`, because a
 * Sinhala reader who taps Feedback has to reach the form in Sinhala — see the
 * note on `LANG_PARAM` in lib/i18n/config.ts. The English page hands in
 * nothing and gets identity.
 */
export type HrefMap = (href: string) => string;

const ROW = "inline-flex min-h-11 min-w-11 items-center hover:underline";

/**
 * Privacy, Terms, contact and the ad-measurement switch, as `<li>` rows.
 *
 * A fragment rather than its own list, so the English footer keeps Log in and
 * Get started above them in the one column it already has.
 *
 * Feedback is in here, which is the second half of the same finding: the
 * English footer did carry it, in the *Product* column between "FAQ" and the
 * guides. A buyer hunting for "how do I reach a human about money" reads the
 * legal column, finds Privacy, Terms and a privacy switch, and concludes there
 * is nobody to write to. It is cheap for one link to appear in both columns
 * and expensive for it to appear in neither of the two a reader looks in.
 *
 * `prefetch={false}` on all four, and on the contact link below: a footer row
 * scrolling into view is not a reader about to open the privacy policy, and
 * left at the default each of these fetched its page (16 KB for /privacy) on
 * phone data the moment the footer appeared. `false` is never in this router,
 * viewport or hover; the tap still navigates client-side.
 */
export function LegalLinks({ t, href = (h) => h }: { t: FooterT; href?: HrefMap }) {
  return (
    <>
      <li>
        <Link href={href("/feedback")} prefetch={false} className={ROW}>
          {t("landing.footer.feedback")}
        </Link>
      </li>
      <li>
        <Link href={href("/privacy")} prefetch={false} className={ROW}>
          {t("landing.footer.privacy")}
        </Link>
      </li>
      <li>
        <Link href={href("/terms")} prefetch={false} className={ROW}>
          {t("landing.footer.terms")}
        </Link>
      </li>
      {/* The standing way back to the ad-measurement switch, for the reader
          the consent strip never asks and the one who already answered it.
          components/PrivacyChoices.tsx is what the anchor lands on; /try's
          micro-footer carries the same key. */}
      <li>
        <Link href={href("/privacy#choices")} prefetch={false} className={ROW}>
          {t("common.privacyChoices")}
        </Link>
      </li>
    </>
  );
}

/**
 * The address, next to the sentence that tells you to use it.
 *
 * The pricing card promises "Email us within 7 days of your first payment for
 * a full refund" (`landing.pricing.riskBody`) on a page that printed no
 * address anywhere. The only page that got this right was `/upgrade`, which a
 * signed-out stranger cannot reach without first making an account — so the
 * one line a buyer would act on before paying was unactionable at the exact
 * moment of the decision. On the nine translated pages it was worse: the same
 * promise, and not a single `mailto:`, address or contact link on the whole
 * document.
 *
 * Two routes, deliberately, and neither depends on a mail client existing.
 * `CopyEmail` prints the address as its own label — tests/copy-address-stays
 * holds it to that in every state, success and failure — so it stays readable
 * and selectable even where the clipboard write is refused, which is a
 * plain-http origin, a proxied school network, or a Safari write outside a
 * gesture. It is an anchor as well as a copy, and the distinction matters: a
 * *bare* `mailto:` would be the wrong control here, because the large majority
 * of this product's paid traffic arrives inside Instagram's in-app browser,
 * where `mailto:` frequently does nothing at all and does it silently. One tap
 * does both, so the reader whose composer never opens still has the address.
 * `/feedback` is a form that works signed out, so it is the third route, and
 * the one that needs no mail client at all.
 *
 * The two words a copy can end in come from here rather than from inside the
 * control: these ten pages have a translator and /terms and /privacy do not,
 * so the reader of a Sinhala landing page is told about a failed copy in
 * Sinhala. `pack.copied` / `pack.copyFailed` are the same two strings every
 * other copy button in the app already shows, so this costs no new key.
 */
export function SupportContact({
  t,
  href = (h) => h,
  className,
}: {
  t: FooterT;
  href?: HrefMap;
  className?: string;
}) {
  return (
    <span className={className} style={{ color: S.muted }}>
      <CopyEmail
        style={{ color: S.text, font: "inherit" }}
        words={{ ok: t("pack.copied"), failed: t("pack.copyFailed") }}
      />
      {" · "}
      <Link href={href("/feedback")} prefetch={false} className="hover:underline" style={{ color: S.text }}>
        {t("landing.footer.feedback")}
      </Link>
    </span>
  );
}

/**
 * The whole footer for a translated landing page.
 *
 * The language switcher moves inside it rather than being replaced by it. Its
 * two jobs are unchanged and one of them could not be done any other way: a
 * set of pages that only reference each other through `<link rel="alternate">`
 * in the head is a set of pages with no internal links at all, so a crawler
 * needs these anchors in the body. They are still anchors with `hrefLang`,
 * still not `nofollow`, and still the one-click way out for a reader who
 * landed on the wrong translation.
 */
export function PublicFooter({
  t,
  href,
  languageNav,
}: {
  t: FooterT;
  href: HrefMap;
  /** The `<nav>` of sibling locales, rendered by the page that knows them. */
  languageNav: React.ReactNode;
}) {
  return (
    <footer
      className="mx-auto max-w-3xl px-5 pb-10 sm:px-6"
      style={{ borderTop: `1px solid ${S.border}` }}
    >
      <nav aria-label={t("landing.footer.accountLegal")} className="pt-8">
        <p className="label">{t("landing.footer.accountLegal")}</p>
        {/* No gap between the rows, and min-h-11 on each: the rows have to be
            44px apart as well as 44px tall, or a target that overlaps its
            neighbour is aimed at just as carefully as a small one. The same
            spelling the English footer's lists already use. */}
        <ul className="mt-2 text-sm" style={{ color: S.prose }}>
          <LegalLinks t={t} href={href} />
        </ul>
        {/* Honest about where two of those links land. /terms and /privacy are
            English-only by deliberate decision — see the docblock in
            components/CopyEmail.tsx — and a machine-translated contract is
            worse than an English one, because it reads as binding and is not.
            So the reader is told before the tap rather than after it. */}
        <p className="mt-2 text-xs" style={{ color: S.muted }}>
          {t("landing.footer.legalEnglish")}
        </p>
      </nav>
      {languageNav}
      <p className="mt-6 text-xs" style={{ color: S.muted }}>
        {t("landing.footer.copyright")}
      </p>
    </footer>
  );
}
