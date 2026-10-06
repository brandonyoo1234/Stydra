import type { Metadata } from "next";
import Link from "next/link";
import { NavLogo } from "@/components/NavLogo";
import { Icon } from "@/components/Icon";
import { S } from "@/lib/theme-tokens";
import { PublicFooter, SupportContact } from "@/components/PublicFooter";
import { LocaleLinks } from "@/components/LocaleLinks";
import { loginPath, signupPath } from "@/lib/auth-intent";
import { PLAN_CARDS, PRICE_USD } from "@/lib/plan";
import { DISCOUNT_PERCENT } from "@/lib/checkout";
import { launchPriceLabel } from "@/lib/launch-price";
import { landingYearly } from "@/lib/landing-yearly";
import { SITE_CARD, SITE_NAME, canonicalUrl, localeAlternates } from "@/lib/public-pages";
import {
  DEFAULT_LOCALE,
  LANG_PARAM,
  bcp47,
  getDictionary,
  loadDictionary,
  localeHomePath,
  translate,
  type Dictionary,
  type Locale,
} from "@/lib/i18n";
import { SINHALA_FALLBACK_ATTR, sinhalaLandingFontCss } from "@/lib/i18n/sinhala-fonts";
import { seoMeta } from "@/lib/i18n/seo-meta";

/**
 * The landing page, server-rendered, in one language.
 *
 * `app/landing-page.tsx` is already translated into all ten — 127 `t()` calls —
 * and none of it is visible to a search engine. The locale is chosen in the
 * browser, from `localStorage` and `navigator.language`, so what leaves the
 * server is English every time and there is exactly one URL for a crawler to
 * hold it under. Ten languages of copy, written and paid for, indexed as one
 * English page.
 *
 * That is not a thing hreflang can fix on its own, because hreflang annotates
 * URLs and there was only ever one. So this component is the other half: the
 * same pitch, rendered on the server from a named dictionary, at an address
 * that *is* that language — `/es`, `/fr`, `/ja`. Ten URLs, each one indexable
 * as itself, cross-declared through `alternates.languages` (see
 * `localeAlternates` in lib/public-pages.ts).
 *
 * **Why this is a separate component and not the landing page with a prop.**
 * `app/landing-page.tsx` is a client component and has to be: it carries the
 * scroll story, the animated preview reel, the signed-in dashboard swap and
 * the auth check. None of that survives a crawl, all of it is heavy, and the
 * reason it can be client-side is precisely that a visitor who has chosen a
 * language is not the visitor this page is for. What is needed here is the
 * opposite: no JavaScript in the critical path, every word in the HTML, one
 * fixed language. Sharing a component between those two would mean the
 * animated page constraining what the indexed page can say, which is how the
 * indexed page ends up empty.
 *
 * **The two halves that must not drift** are the words and the numbers, and
 * neither is written here: the copy is the same `landing.*` dictionary the
 * client page renders, and the prices come through it from the same table
 * `PRICE_USD` feeds. This file is layout.
 *
 * **Every outbound link carries `?lang=`.** A Spanish reader who lands on `/es`
 * and clicks "Start free" arrives at an app that reads `navigator.language` —
 * and in most of the countries these pages are for, the phone is set to
 * English (the note on `LANG_PARAM` in lib/i18n/config.ts is about exactly
 * this). Without the parameter the entire funnel after the click is in the
 * wrong language, which wastes the whole page.
 */

const TINT = "color-mix(in srgb, var(--primary) 10%, transparent)";
const TINT_BORDER = "color-mix(in srgb, var(--primary) 25%, transparent)";

/** `href` with this page's language attached, so the click keeps it. */
function inLang(href: string, locale: Locale): string {
  if (locale === DEFAULT_LOCALE) return href;
  const [path, hash = ""] = href.split("#");
  const join = path.includes("?") ? "&" : "?";
  return `${path}${join}${LANG_PARAM}=${locale}${hash ? `#${hash}` : ""}`;
}

/**
 * A link out of this page, carrying the language with it.
 *
 * A component rather than `href={inLang("/try", locale)}` at each of the six
 * call sites, for two reasons. The first is that forgetting one is silent and
 * expensive: a Spanish reader who clicks the CTA that lost its parameter lands
 * in an English app, and the entire page they just read was spent getting them
 * to that click. Wrapping it means the plain thing to write is the right one.
 *
 * The second is that the destination stays a readable literal — `href="/try"`
 * — rather than disappearing into a call. tests/demo-reachable.test.ts checks
 * that every public landing page offers the no-signup demo by reading the
 * markup for that literal, and a page that builds its hrefs out of function
 * calls is a page that rule silently stops covering. It is a rule worth being
 * covered by: `/try` is the only door here that doesn't ask for an email.
 */
function LangLink({
  href,
  locale,
  className,
  style,
  prefetch,
  children,
}: {
  href: string;
  locale: Locale;
  className?: string;
  style?: React.CSSProperties;
  /**
   * `false` for a link to a page the reader is not about to open — the terms
   * under the prices. Left out, the link prefetches as the two doors must.
   */
  prefetch?: false;
  children: React.ReactNode;
}) {
  return (
    <Link href={inLang(href, locale)} prefetch={prefetch} className={className} style={style}>
      {children}
    </Link>
  );
}

/** A section heading and its eyebrow, the shape every band below shares. */
function Band({
  eyebrow,
  title,
  desc,
  note,
  children,
  id,
}: {
  eyebrow: string;
  title: string;
  desc?: string;
  /**
   * One line directly under `desc`, for when the description makes a promise
   * the reader has to be able to act on. Only the pricing band uses it, and
   * only because `landing.pricing.riskBody` says "email us" — see the docblock
   * on `SupportContact`.
   */
  note?: React.ReactNode;
  children: React.ReactNode;
  id?: string;
}) {
  return (
    <section id={id} className="mx-auto max-w-3xl px-5 py-14 sm:px-6">
      {/* Five bands, five all-caps tracked kickers in the brand colour, one
          above every heading on the page. It is the most-reproduced landing
          grammar there is, and it is why a reader clocks a page as generated
          before reading a word of it. `.label` is the same word at the same
          place in `--muted`: it names the section and then gets out of the
          way of the heading under it, which is the whole job of an eyebrow.
          The copy itself is untouched — ten translations of it are frozen
          until the destination split reads out. */}
      <p className="label mb-2">{eyebrow}</p>
      <h2 className="font-display text-2xl font-bold text-balance sm:text-3xl" style={{ color: S.text }}>
        {title}
      </h2>
      {desc ? (
        <p className="mt-3 max-w-[var(--measure)] text-base leading-relaxed" style={{ color: S.prose }}>
          {desc}
        </p>
      ) : null}
      {note}
      <div className="mt-8">{children}</div>
    </section>
  );
}

/** One numbered step. */
function Step({ n, title, body }: { n: number; title: string; body: string }) {
  return (
    <li className="flex gap-3.5">
      {/* The numeral stays: three steps in order is a real sequence and the
          order is information the reader needs, which is the one case a
          number on a section earns its place. The 32px tinted disc around it
          does not — it made each step's index the heaviest object in its row,
          heavier than the step's own title. A mono figure at the title's size
          in `--muted` counts without competing. */}
      <span aria-hidden className="mono w-4 shrink-0 text-sm leading-6" style={{ color: S.muted }}>
        {n}
      </span>
      <div>
        <h3 className="font-semibold" style={{ color: S.text }}>
          {title}
        </h3>
        <p className="mt-1 max-w-[var(--measure)] text-sm leading-relaxed" style={{ color: S.prose }}>
          {body}
        </p>
      </div>
    </li>
  );
}

/** One plan column. `features` is already filtered of the keys a plan lacks. */
function Plan({
  name,
  desc,
  price,
  per,
  note,
  yearly,
  features,
  cta,
  href,
  locale,
  featured,
}: {
  name: string;
  desc: string;
  price: string;
  per: string;
  /** One line under the price — the launch discount, or the first pack's size. */
  note?: string | null;
  /** The year, under the month — Pro only, and null with no yearly checkout. */
  yearly?: { price: string; percent: number } | null;
  features: string[];
  cta: string;
  href: string;
  locale: Locale;
  featured?: boolean;
}) {
  return (
    // A subgrid from `sm` up, so the three columns line up row for row.
    // Free, Pro and Max are sold in a sentence each and the sentences are
    // two, five and four lines long in Spanish — different again in each of
    // the ten locales — so the prices sat at three different heights and the
    // tick lists began at three more. Every fix that hard-codes a height is
    // a fix for one translation. Handing the rows to the parent grid instead
    // means the name, the sentence, the price, the list and the button each
    // get one track shared across all three plans, whatever a translator
    // writes. `gap-0` because the tracks keep their own `mt-` spacing and
    // would otherwise also inherit the 20px gutter between the columns.
    <div
      className="flex flex-col rounded-xl p-6 sm:grid sm:grid-rows-subgrid sm:row-span-5 sm:gap-0"
      style={{
        background: featured ? TINT : S.surface,
        border: `1px solid ${featured ? TINT_BORDER : S.border}`,
      }}
    >
      <h3 className="text-lg font-bold" style={{ color: S.text }}>
        {name}
      </h3>
      <p className="mt-1 text-sm" style={{ color: S.muted }}>
        {desc}
      </p>
      {/* One element, so the note stays inside the price's track: a sixth child
          would give the subgrid a row the parent never declared. */}
      <div className="mt-4">
        <p className="font-display tnum text-3xl font-bold" style={{ color: S.text }}>
          {price}
          <span className="text-base font-normal" style={{ color: S.muted }}>
            {" "}
            {per}
          </span>
        </p>
        {/* A link, not a second button, as on the English landing: the card's
            button is the month it quotes (`billing=monthly`), so without this
            the year would be offered nowhere before checkout. Inside the
            price's element so the subgrid keeps its five rows; `tap tap-tall`
            makes it 44px for a thumb without moving anything on the card. */}
        {yearly && (
          <LangLink
            href={signupPath("/upgrade?plan=pro&billing=yearly")}
            locale={locale}
            className="tnum relative tap tap-tall mt-1.5 block w-fit text-sm underline underline-offset-4"
            style={{ color: S.prose }}
          >
            {translate(locale, "common.orYearly", { price: yearly.price, percent: yearly.percent })}
          </LangLink>
        )}
        {note && (
          <p className="tnum mt-1.5 text-xs font-medium" style={{ color: S.primary }}>
            {note}
          </p>
        )}
      </div>
      {/* `flex-1` so the three CTAs below land on one line: the plans carry
          six, six and seven features and a locale is free to be mid-
          translation, so the buttons sat at three different heights in every
          language. The tick comes down to 16px — at the default 20 it was
          larger than the 14px feature it marks — and takes the brand colour,
          which is the one place on this page a tint reads as confirmation
          rather than as decoration. */}
      <ul className="mt-5 flex flex-1 flex-col gap-2 text-sm" style={{ color: S.prose }}>
        {features.map((f) => (
          <li key={f} className="flex gap-2">
            <Icon name="check" size={16} className="mt-0.5" style={{ color: S.primary }} />
            <span>{f}</span>
          </li>
        ))}
      </ul>
      {/* Three towers, and until now three identical filled buttons on top of
          them, so the recommended plan was signalled only by a background
          tint the reader has to compare across columns to notice. The filled
          control goes to the featured column and the other two take the quiet
          variant: the emphasis is now in the thing being chosen between. Both
          classes bring the hover, the press and the focus ring that a
          hand-rolled button carries none of. */}
      <LangLink
        href={href}
        locale={locale}
        // `min-h-11` is the 44px floor. `py-3` on a 1.2 line-height 14px
        // label comes to about 41px, which is close enough to look fine and
        // still under the size a thumb reliably hits — and the footer links
        // on this same page already carry the floor, so the buy button was
        // the one control below it. `flex items-center justify-center` in
        // place of `text-center` because a min-height only centres what it is
        // told to: the card is `flex flex-col`, so this anchor is a flex item
        // whose text would otherwise sit at the top of the taller box.
        className={`${featured ? "btn-glow" : "btn-ghost"} mt-6 flex min-h-11 items-center justify-center px-4 py-3 text-sm no-underline`}
      >
        {cta}
      </LangLink>
    </div>
  );
}

/**
 * The `f1…fN` run under a plan, read off the dictionary rather than numbered
 * here.
 *
 * The three plans have six, six and seven features, and a locale is free to be
 * mid-translation. Mapping `[1,2,3,4,5,6]` would print `undefined` into the
 * page for the seventh and for anything a translator has not reached; reading
 * the run stops at whatever is actually there. Same rule as `lib/faq.ts`, and
 * for the same reason.
 */
function planFeatures(pricing: Record<string, string>, prefix: string): string[] {
  const out: string[] = [];
  for (let n = 1; ; n++) {
    const value = pricing[`${prefix}F${n}`];
    if (typeof value !== "string" || !value) break;
    out.push(value);
  }
  return out;
}

/** The `q<n>`/`a<n>` pairs, the way lib/faq.ts reads the English ones. */
function faqEntries(faq: Record<string, string>): { q: string; a: string }[] {
  const out: { q: string; a: string }[] = [];
  for (let n = 1; ; n++) {
    const q = faq[`q${n}`];
    const a = faq[`a${n}`];
    if (!q || !a) break;
    out.push({ q, a });
  }
  return out;
}

/**
 * Structured data for one translated page.
 *
 * `inLanguage` is the field that stops these ten looking like ten copies of one
 * thing. Without it the graph on `/es` is byte-identical to the graph on `/ja`
 * apart from the URL, and the FAQ markup — which is the part that earns a rich
 * result — is the strongest signal on the page that they are duplicates.
 *
 * The questions come off the same array the page renders below, for the reason
 * `lib/faq.ts` exists: Google drops the rich result when FAQPage markup is not
 * the content of the page, and two lists that have to agree eventually don't.
 */
function jsonLdFor(locale: Locale, dict: Dictionary, faqs: { q: string; a: string }[]) {
  const url = canonicalUrl(localeHomePath(locale));
  return {
    "@context": "https://schema.org",
    "@graph": [
      {
        "@type": "SoftwareApplication",
        name: "Stydra",
        url,
        applicationCategory: "EducationalApplication",
        operatingSystem: "Web",
        inLanguage: bcp47(locale),
        description: dict.landing.hero.subtitle,
        offers: {
          "@type": "Offer",
          price: "0",
          priceCurrency: "USD",
          description: dict.landing.pricing.freeDesc,
        },
      },
      {
        "@type": "FAQPage",
        inLanguage: bcp47(locale),
        mainEntity: faqs.map((f) => ({
          "@type": "Question",
          name: f.q,
          acceptedAnswer: { "@type": "Answer", text: f.a },
        })),
      },
    ],
  };
}

/**
 * The `<head>` of one translated landing page.
 *
 * Not `shareMeta`, and the difference is the whole point of these pages.
 * `shareMeta` builds `alternates: { canonical }` — one URL, no siblings — which
 * is right for a page that exists once. These exist ten times, and a cluster of
 * near-identical pages with no `languages` map is the duplicate-content shape
 * that gets nine of them dropped. `localeAlternates` carries both halves; see
 * its docblock in lib/public-pages.ts for why the map is whole on every page.
 *
 * `images` is stated rather than omitted. None of these segments holds an
 * `opengraph-image.tsx`, and `mergeStaticMetadata` tests the key with
 * `hasOwnProperty` — so an `openGraph` block that names no images is a page
 * that unfurls as a blank rectangle, not one that inherits the site card.
 *
 * The title and description are the search-result line from
 * lib/i18n/seo-meta.ts — the product named in that language's search words —
 * not the hero, which stays the page's `<h1>`: a slogan is a headline nobody
 * types into a search box. The title goes through the root layout's
 * `%s · Stydra` template like every other page's.
 */
export async function localeLandingMetadata(locale: Locale): Promise<Metadata> {
  const { title, description } = seoMeta(locale);
  return {
    title,
    description,
    alternates: localeAlternates(locale),
    openGraph: {
      type: "website",
      siteName: SITE_NAME,
      locale: bcp47(locale).replace("-", "_"),
      url: canonicalUrl(localeHomePath(locale)),
      title,
      description,
      images: [SITE_CARD],
    },
    twitter: {
      card: "summary_large_image",
      title,
      description,
      images: [SITE_CARD],
    },
  };
}

export default async function LocalizedLanding({ locale }: { locale: Locale }) {
  // Server-side the dictionaries are ordinary modules; the code-splitting this
  // await exists for is a browser concern. Awaiting it anyway rather than
  // importing the map directly keeps one loader for both sides — a dictionary
  // that fails to resolve is then the same failure in both places, rather than
  // a build that succeeds and a client that silently falls back to English.
  await loadDictionary(locale);
  const dict = getDictionary(locale);
  const L = dict.landing;
  const faqs = faqEntries(L.faq as unknown as Record<string, string>);
  const pricing = L.pricing as unknown as Record<string, string>;
  const tag = bcp47(locale);

  // The demo needs no account and is the honest first click; the account link
  // is second. Both go through LangLink, which carries the language — see the
  // note on it above.
  const signUpHref = signupPath("/upload");
  // The same two lines app/landing-page.tsx prints under its prices, from the
  // same tables: the first pack's size, and the launch discount's first month,
  // which disappears when the discount is switched off.
  const freeNote = translate(locale, "landing.pricing.freeFirstPack", { cards: PLAN_CARDS.pro });
  const proFirst = launchPriceLabel(PRICE_USD.pro, L.pricing.pricePro);
  const proNote = proFirst
    ? translate(locale, "upgrade.firstMonth", { first: proFirst, percent: DISCOUNT_PERCENT })
    : null;
  // The year under Pro's month, in this locale's notation — lib/landing-yearly.ts.
  // Null, and the card is as it was, until a yearly checkout exists.
  const proYearly = landingYearly(L.pricing.pricePro);

  return (
    // `lang` on the wrapper as well as on <html>: the document's own attribute
    // is set before hydration by the script in lib/i18n/pre-hydration.ts, which
    // is a browser doing it. A crawler that reads the served HTML without
    // running scripts sees `lang="en"` on <html> and needs to be told here, at
    // the element, what language these words are (WCAG 3.1.2 covers the same
    // ground for a screen reader).
    <div lang={tag} {...(locale === "si" ? { [SINHALA_FALLBACK_ATTR]: "" } : {})}>
      {locale === "si" && (
        // Names the system Sinhala face so that layout does not ask the OS
        // for a font on every text run. That lookup was about a second of
        // first layout on a phone-speed CPU. It is the same face the lookup
        // returned, so the glyphs do not change. See lib/i18n/sinhala-fonts.ts.
        <style dangerouslySetInnerHTML={{ __html: sinhalaLandingFontCss() }} />
      )}
      <script
        type="application/ld+json"
        // Escaping `<` for the same reason app/page.tsx does: dictionary copy is
        // prose from ten translators and none of it is guaranteed markup-free.
        dangerouslySetInnerHTML={{
          __html: JSON.stringify(jsonLdFor(locale, dict, faqs)).replace(/</g, "\\u003c"),
        }}
      />

      <nav style={{ borderBottom: `1px solid ${S.border}` }}>
        <div className="mx-auto flex max-w-3xl items-center justify-between px-4 py-3.5 sm:px-6">
          <LangLink
            href="/"
            locale={locale}
            className="flex min-w-[32px] items-center py-1.5 no-underline"
          >
            <span className="flex h-[32px] min-w-0 flex-wrap items-center gap-x-2.5 overflow-hidden">
              <NavLogo size={32} eager />
              <span className="whitespace-nowrap text-lg font-semibold" style={{ color: S.text }}>
                Stydra
              </span>
            </span>
          </LangLink>
          {/* The way back in for an account that already exists, beside the
              demo — the same pair the English homepage's header keeps on a
              phone. Its padding is the room the wordmark needs: with 20 px
              at the bar's sides and 12 px here, "Stydra" had left the bar in
              Spanish at 320 and in Sinhala up to 360. The link has no
              outline, so the padding it gives up is not seen; `min-w-11`
              keeps the two-character 登录 a 44 px target. */}
          <div className="flex shrink-0 items-center gap-1">
            <LangLink
              href={loginPath()}
              locale={locale}
              className="min-w-11 whitespace-nowrap px-1 py-3 text-center text-sm font-medium no-underline min-[360px]:px-2 sm:px-3"
              style={{ color: S.text }}
            >
              {L.nav.login}
            </LangLink>
            {/* The demo, and the one filled button in the header. `py-2`
                alone drew it 35px — `.btn-glow`'s own line-height undercuts
                the one `text-sm` brings — so the floor is stated, as it is
                on the English homepage; the login link beside it is 44
                already, so the bar does not grow. */}
            <LangLink
              href="/try"
              locale={locale}
              className="btn-glow inline-flex min-h-11 items-center whitespace-nowrap px-3 py-2 text-sm no-underline sm:px-4"
            >
              {L.nav.tryShort}
            </LangLink>
          </div>
        </div>
      </nav>

      {/*
        The landmark the skip link lands on. Every screen in this app has one
        (tests/skip-link.test.ts), and `tabIndex={-1}` is the half that does the
        work: without it the browser scrolls to the target and leaves focus on
        the link, so the next Tab resumes at the top of the nav the reader just
        asked to skip.

        The nav above and the language switcher below sit outside it, which is
        the point of a landmark — the switcher especially, since a reader who
        landed on the wrong translation wants the one control that is not part
        of the page's content.
      */}
      <main id="main" tabIndex={-1}>
        <header className="mx-auto max-w-3xl px-5 pt-14 pb-6 sm:px-6">
          <p className="label">{L.hero.eyebrow}</p>
          <h1
            className="font-display mt-3 text-3xl font-bold leading-tight text-balance sm:text-5xl"
            style={{ color: S.text }}
          >
            {L.hero.titleLine1}{" "}
            <span style={{ color: S.primary }}>
              {L.hero.titleStart}
              {L.hero.titleHighlight}
            </span>
          </h1>
          <p className="mt-5 max-w-[var(--measure)] text-lg leading-relaxed" style={{ color: S.prose }}>
            {L.hero.subtitle}
          </p>
          <div className="mt-7 flex flex-wrap gap-3">
            {/* Two buttons rolled by hand — a filled one and an outlined one,
                at a radius and a weight nothing else in the app uses, with no
                hover, no press and no focus ring between them. The app owns
                that pair already. Using it is what makes the ten localized
                pages look like the product they are selling. The filled one
                carries `min-h-11` because `py-3 text-sm` on it draws 43px,
                and 44 is what the funnel's filled buttons are held to
                (tests/tap-target.test.ts). */}
            <LangLink
              href="/try"
              locale={locale}
              className="btn-glow inline-flex min-h-11 items-center justify-center px-5 py-3 text-sm no-underline"
            >
              {L.hero.ctaSecondary}
            </LangLink>
            <LangLink
              href={signUpHref}
              locale={locale}
              className="btn-ghost px-5 py-3 text-sm no-underline"
            >
              {L.hero.ctaPrimary}
            </LangLink>
          </div>
          <p className="mt-4 text-sm" style={{ color: S.muted }}>
            {L.hero.reassurance}
          </p>
        </header>

        <Band eyebrow={L.how.eyebrow} title={L.how.title} desc={L.how.desc}>
          <ol className="flex flex-col gap-6">
            <Step n={1} title={L.how.step1Title} body={L.how.step1Desc} />
            <Step n={2} title={L.how.step2Title} body={L.how.step2Desc} />
            <Step n={3} title={L.how.step3Title} body={L.how.step3Desc} />
          </ol>
        </Band>

        <Band eyebrow={L.toolkit.eyebrow} title={L.toolkit.title}>
          {/* Six identically sized bordered cards in a 2x3 grid, each a title
              over two lines of prose: the card grid by name, and a shape that
              says nothing about the six tools it holds beyond "there are
              six". A hairline list reads top to bottom at any width, needs no
              breakpoint, and gives the eye a column to scan instead of a
              field to sweep. */}
          <div className="rows">
            {[
              { t: L.toolkit.reviewTitle, d: L.toolkit.reviewDesc },
              { t: L.toolkit.tutorTitle, d: L.toolkit.tutorDesc },
              { t: L.toolkit.quizTitle, d: L.toolkit.quizDesc },
              { t: L.toolkit.solverTitle, d: L.toolkit.solverDesc },
              { t: L.toolkit.audioTitle, d: L.toolkit.audioDesc },
              { t: L.toolkit.weakspotsTitle, d: L.toolkit.weakspotsDesc },
            ].map((tool) => (
              <div key={tool.t} className="py-4 first:pt-0 last:pb-0">
                <h3 className="font-semibold" style={{ color: S.text }}>
                  {tool.t}
                </h3>
                <p className="mt-1 max-w-[var(--measure)] text-sm leading-relaxed" style={{ color: S.prose }}>
                  {tool.d}
                </p>
              </div>
            ))}
          </div>
        </Band>

        <Band eyebrow={L.difference.eyebrow} title={L.difference.title} desc={L.difference.desc}>
          <div className="flex flex-col gap-6">
            {[
              {
                t: L.difference.row1Title,
                b: L.difference.row1Body,
                them: L.difference.row1Them,
              },
              {
                t: L.difference.row2Title,
                b: L.difference.row2Body,
                them: L.difference.row2Them,
              },
              {
                t: L.difference.row3Title,
                b: L.difference.row3Body,
                them: L.difference.row3Them,
              },
            ].map((row) => (
              <div key={row.t}>
                <h3 className="font-semibold" style={{ color: S.text }}>
                  {row.t}
                </h3>
                <p className="mt-1 max-w-[var(--measure)] text-sm leading-relaxed" style={{ color: S.prose }}>
                  {row.b}
                </p>
                <p className="mt-1 text-sm italic" style={{ color: S.muted }}>
                  {row.them}
                </p>
              </div>
            ))}
          </div>
        </Band>

        <Band
          eyebrow={L.pricing.eyebrow}
          title={L.pricing.title}
          desc={L.pricing.riskBody}
          /* `riskBody` is the refund promise — "email us within 7 days" — and
             until now this page answered it with no address, no `mailto:` and
             no contact link anywhere on the document. The one page that got it
             right was /upgrade, which is behind the account wall. */
          note={
            <SupportContact
              t={(key, vars) => translate(locale, key, vars)}
              href={(href) => inLang(href, locale)}
              className="mt-2 block text-sm"
            />
          }
          id="pricing"
        >
          <div className="grid gap-5 sm:grid-cols-3 sm:grid-rows-[auto_auto_auto_1fr_auto]">
            <Plan
              name={L.pricing.freeName}
              desc={L.pricing.freeDesc}
              price={L.pricing.priceFree}
              per={L.pricing.forever}
              note={freeNote}
              features={planFeatures(pricing, "free")}
              cta={L.pricing.freeCta}
              href={signUpHref}
              locale={locale}
            />
            <Plan
              featured
              name={L.pricing.proName}
              desc={L.pricing.proDesc}
              price={L.pricing.pricePro}
              per={L.pricing.perMonth}
              note={proNote}
              yearly={proYearly}
              features={planFeatures(pricing, "pro")}
              cta={L.pricing.proCta}
              // `billing=monthly` because the month is what this card quotes:
              // /upgrade opens on the year unless the link says otherwise, and
              // the buyer would meet a first payment 7.5x the one read here.
              href={signupPath("/upgrade?plan=pro&billing=monthly")}
              locale={locale}
            />
            <Plan
              name={L.pricing.maxName}
              desc={L.pricing.maxDesc}
              price={L.pricing.priceMax}
              per={L.pricing.perMonth}
              features={planFeatures(pricing, "max")}
              cta={L.pricing.maxCta}
              href={signupPath("/upgrade?plan=max&billing=monthly")}
              locale={locale}
            />
          </div>
          {/* The cards sell "Unlimited"; this line says what bounds it, and
              links the terms paragraph that does. Same key and 44px row as
              /upgrade and the English landing —
              tests/unlimited-discloses-fair-use.test.ts. */}
          <p className="mt-4">
            <LangLink
              href="/terms#fair-use"
              locale={locale}
              prefetch={false}
              className="inline-flex min-h-11 items-center text-xs underline underline-offset-4"
              style={{ color: S.muted }}
            >
              {translate(locale, "upgrade.fairUseNote")}
            </LangLink>
          </p>
        </Band>

        <Band eyebrow={L.faq.eyebrow} title={L.faq.title}>
          <div className="flex flex-col gap-6">
            {faqs.map((f) => (
              <div key={f.q}>
                <h3 className="font-semibold" style={{ color: S.text }}>
                  {f.q}
                </h3>
                <p className="mt-1 max-w-[var(--measure)] text-sm leading-relaxed" style={{ color: S.prose }}>
                  {f.a}
                </p>
              </div>
            ))}
          </div>
        </Band>

        <section className="mx-auto max-w-3xl px-5 py-14 sm:px-6">
          <div
            className="rounded-xl p-8 text-center"
            style={{ background: TINT, border: `1px solid ${TINT_BORDER}` }}
          >
            <h2 className="font-display text-2xl font-bold text-balance sm:text-3xl" style={{ color: S.text }}>
              {L.finalCta.titleLine1}{" "}
              <span style={{ color: S.primary }}>{L.finalCta.titleHighlight}</span>
            </h2>
            <p
              className="mx-auto mt-3 max-w-xl text-base leading-relaxed"
              style={{ color: S.prose }}
            >
              {L.finalCta.subtitle}
            </p>
            <LangLink
              href="/try"
              locale={locale}
              className="btn-glow mt-6 inline-flex min-h-11 items-center justify-center px-5 py-3 text-sm no-underline"
            >
              {L.finalCta.button}
            </LangLink>
          </div>
        </section>
      </main>

      {/*
        A real footer, where there was a language nav and a copyright line.

        This page sells: it renders the three-plan table with a live $19.99 and
        a "Get Pro" button that opens the signup half of the checkout. It did
        that with no Terms link, no Privacy link, no way to reach a person and
        no `<footer>` element on the document at all — and it is nine pages,
        the nine the advertising is aimed at. components/PublicFooter.tsx
        carries the four links and the note about which language the two legal
        documents are in; the language switcher moves inside it, unchanged.

        `inLang` on every link in it: a Sinhala reader who opens the feedback
        form has to find it in Sinhala, which is the same rule every other exit
        from this page is already on.
      */}
      <PublicFooter
        t={(key, vars) => translate(locale, key, vars)}
        href={(href) => inLang(href, locale)}
        languageNav={
          /*
            The language switcher, as links rather than as the client-side
            picker.

            Two jobs, and the crawler's is the one that could not be done any
            other way. `alternates.languages` in the page's metadata declares
            these ten to Google; a crawler that follows links needs them in the
            body as well, and a set of pages that only reference each other
            through `<link>` tags in the head is a set of pages with no internal
            links at all. The reader's job is the ordinary one: someone who
            lands on the wrong translation can leave it in one click, without
            hunting for a control that needs JavaScript to appear.

            `hrefLang` on each anchor because these links are exactly what the
            attribute is for, and `rel` is left off: these are alternates, not
            `nofollow` — being followed is the point.

            The same component `/` renders, rather than a second copy of the
            list: the copy this page used to carry had 30 px rows where the
            home's are 44, and would have kept prefetching eight other
            languages' landings on scroll after the home stopped.
          */
          <LocaleLinks
            current={locale}
            label={dict.nav.language}
            className="mt-8"
            color={S.primary}
          />
        }
      />
    </div>
  );
}
