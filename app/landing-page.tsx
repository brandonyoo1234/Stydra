"use client";

import { loadSupabase } from "@/lib/supabase-lazy";
import Link from "next/link";
import dynamic from "next/dynamic";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useEffectEvent, useRef, useState, useSyncExternalStore, type CSSProperties, type ReactNode } from "react";
import { S } from "@/lib/theme-tokens";
import { loginPath, signupPath } from "@/lib/auth-intent";
import {
  addressCarriesSignIn,
  authAttrFor,
  authHint,
  readerBeforeAsking,
  readerNow,
  subscribeAuthHint,
} from "@/lib/auth-hint";
import { heroHeld } from "@/lib/hero-hold";
import {
  STANDALONE_SIGNED_OUT_HOLD_CSS,
  isStandalone,
  launchesToSignIn,
  standaloneOnServer,
  subscribeStandalone,
} from "@/lib/standalone";
import { isSessionOutage } from "@/lib/supabase-errors";
import LoadFailed from "@/components/LoadFailed";
import { ThemePicker } from "@/components/ThemePicker";
import LanguageSelector from "@/components/LanguageSelector";
import { useI18n } from "@/app/language-provider";
import { fpLabel, fpLang, fpText, settleFirstPaint } from "@/lib/i18n/first-paint";
import { NavLogo } from "@/components/NavLogo";
import { LegalLinks, SupportContact } from "@/components/PublicFooter";
import { LocaleLinks } from "@/components/LocaleLinks";
import { ScrollStory } from "@/components/ScrollStory";
import { startDrawing, useMotionKit } from "@/components/still-motion";
import { useScrolled } from "@/lib/use-scrolled";
import { useFunnelOnce } from "@/lib/use-funnel";
import { CAPABILITIES, RIVALS, capabilityKey, rivalHas } from "@/lib/comparison";
import { LANDING_FAQ } from "@/lib/faq";
import { playReel, REEL_BEATS, REEL_END, type ReelFrame } from "@/lib/preview-reel";
import { reelGate } from "@/lib/reel-gate";
import { Icon, type IconName } from "@/components/Icon";
import { PLAN_CARDS, PRICE_USD } from "@/lib/plan";
import { DISCOUNT_PERCENT } from "@/lib/checkout";
import { launchPriceLabel } from "@/lib/launch-price";
import { landingYearly } from "@/lib/landing-yearly";
import { arrivedFromCheckout, urlWithoutUpgradedParam } from "@/lib/plan-refresh";
import { PAID_RETURN_HOME, paidReturnSignedOut } from "@/lib/paid-return-signed-out";
import { signInHref } from "@/lib/safe-path";

/**
 * The signed-in home is a different page that happens to share a URL. Loading
 * it here rather than importing it keeps the whole dashboard — heatmap,
 * progress ring, checkout links, gamification, the paged Supabase reads — out
 * of the bundle a signed-out visitor downloads, which is most of the traffic
 * this route gets. `ssr: false` because it renders nothing a crawler should
 * see and needs a session that only exists in the browser.
 */
const SignedInHome = dynamic(() => import("./signed-in-home"), { ssr: false });
type HomeView = typeof SignedInHome;
/**
 * The same chunk, asked for beside the session check rather than after it, and
 * the component itself once it has been evaluated.
 *
 * Why the component is kept and not only the download: `dynamic` is a lazy
 * boundary, and a lazy boundary suspends on its first render even when its
 * module is already in memory. React then shows the empty fallback and holds
 * what replaces it for about 300 ms, so that a fallback never flashes — which
 * here was 300 ms of an empty page after every answer, with nothing to wait
 * for. Rendered directly, the home is on screen in the commit that follows the
 * answer. A chunk that fails to arrive leaves `homeNow` empty, and the page
 * falls back to `SignedInHome`, which asks for it again and waits as it did.
 *
 * What the promise answers with is the home's own `readHome` — its five reads,
 * which stay written in that file beside the code that checks each of them —
 * so the session check can start them the moment the chunk is here instead of
 * when the home mounts. Null when the chunk did not arrive: nothing is read
 * early, and the home reads for itself.
 */
let homeNow: HomeView | null = null;
const loadHome = () =>
  import("./signed-in-home").then(
    (m) => { homeNow = m.default; return m.readHome; },
    () => { homeWarm = null; return null; },
  );
let homeWarm: ReturnType<typeof loadHome> | null = null;
const warmHome = () => (homeWarm ??= loadHome());
/**
 * A browser holding a token starts the signed-in home's downloads as this file
 * is evaluated, not when `readSession` runs.
 *
 * `readSession` runs from a mount effect, which is after React has hydrated
 * the whole marketing page — hidden, for this student — and on a cheap phone
 * that is seconds of an idle connection: measured with the CPU held four times
 * slower, the page's own scripts had all arrived by 4.4 s and these three were
 * not asked for until 6.2 s. Nothing they need is known any later than now.
 *
 * It asks for nothing `readSession` would not: the same three downloads, on
 * the same storage guess, and each is kept — `warmHome` in `homeWarm`,
 * `loadSupabase` in its own cache, the import in the module cache — so
 * `readSession` joins these rather than starting its own. One that fails is
 * forgotten by the same rules (`homeWarm` is cleared, and so is the cache in
 * lib/supabase-lazy.ts), and `readSession` asks again and answers for it as it
 * always did; the failure is swallowed here only because nobody is waiting on
 * it yet. No session is read and no request is sent to the auth server: that is
 * still `readSession`'s, once. A browser with no token starts none of it.
 */
if (typeof window !== "undefined" && authHint() === "in") {
  void warmHome();
  void loadSupabase().catch(() => {});
  void import("@/lib/home-reads").catch(() => {});
}

const TINT = "color-mix(in srgb, var(--primary) 10%, transparent)";
const TINT_BORDER = "color-mix(in srgb, var(--primary) 35%, transparent)";
const LINE = `1px solid ${S.border}`;
/**
 * The phone's own monospace for every `.mono` and `font-mono` on this page,
 * set once on the page's root so nothing under it reaches Geist Mono.
 *
 * Why: Chrome fetches a web font the moment it lays out a character the face
 * covers, anywhere in the tree, on screen or not. `/` lays out mono text at
 * first render (the preview's title bar on the first screen, then the How
 * numerals and the toolkit counts below it), so Geist Mono's latin file (23 KB,
 * fetched at the highest priority) shared Slow 4G's pipe with the scripts the
 * Start button waits for. `preload: false` in app/layout.tsx did not stop
 * that; it only stopped the head from asking earlier. A face the device
 * already has costs no bytes and cannot swap, so the text is drawn once.
 *
 * Every face here is fixed-pitch at about Geist Mono's 0.6em advance (Menlo
 * 0.602, SF Mono and Liberation Mono 0.6; Consolas is the narrow one at 0.55),
 * and every mono line on this page has its height set by a utility, so trading
 * Geist Mono for the device's face should move no box. Measured on macOS
 * Chrome only; Windows, Linux and Android are read off their font configs,
 * not seen on a device. Other pages keep Geist Mono: this overrides the token
 * only under this root.
 *
 * No "Courier New" (or "Courier"): Android's fonts.xml aliases both to
 * serif-monospace, which is Cutive Mono, a typewriter serif. Android has none
 * of the names before it, so it would stop there and draw every mono line on
 * this page in a typewriter face. Without it Android falls to the generic
 * `monospace`, Droid Sans Mono. Windows stops at Consolas, Linux at
 * Liberation Mono or the generic.
 *
 * Menlo leads because it is named: Apple devices resolve it straight away.
 * With `ui-monospace` first, first paint came a paired median 44 ms after
 * main's in the w33 pairs (10 pairs; the system alias is looked up at first
 * layout); with Menlo first, 4 ms (6 pairs, noise).
 * `ui-monospace` stays second for any Apple device without Menlo. The
 * rest serve Windows and Linux; Android matches none of them and takes the
 * generic `monospace`.
 * tests/landing-system-mono.test.ts.
 */
const SYSTEM_MONO = 'Menlo, ui-monospace, SFMono-Regular, Consolas, "Liberation Mono", monospace';
const EASE = [0.16, 1, 0.3, 1] as const;

type TFn = (key: string, vars?: Record<string, string | number>) => string;

/**
 * The page is one column of sections, each a 4/8 split: the heading and one
 * lede on the left, the material on the right. No kicker above the heading,
 * no numeral, no icon in a box. The heading is the label.
 */
function SectionHead({ title, lede, children }: { title: string; lede?: string; children?: ReactNode }) {
  return (
    <div className="lg:col-span-4">
      <h2 className="font-display text-3xl font-bold leading-[1.08] sm:text-[2.5rem]" style={{ color: S.text }}>
        {title}
      </h2>
      {lede && (
        <p className="mt-4 max-w-[28em] text-base leading-relaxed" style={{ color: S.prose }}>
          {lede}
        </p>
      )}
      {children}
    </div>
  );
}

/**
 * A picture of the product doing the one thing the page promises: notes go in
 * on the left, a pack comes out on the right. It plays on a loop driven by
 * lib/preview-reel.ts and is hidden from assistive tech as a whole, because
 * it is an illustration and not a control.
 */
function AppPreview({ settled }: { settled: boolean | null }) {
  const { t } = useI18n();
  // Whether storage holds a token: the guess the stylesheet hides this page on.
  // Through the store, so the server and the first client render agree.
  const reader = useSyncExternalStore(subscribeAuthHint, readerNow, readerBeforeAsking);
  const [{ phase, stepCount, cardCount }, setFrame] = useState<ReelFrame>(REEL_BEATS[0].frame);
  // The reel hands over a frame thirteen times every nine seconds for as long
  // as the page is open, and this window is on the first screen of a page some
  // 13,000 px long: read down to the pricing or the footer and it was still
  // re-rendering, with Framer animating it, far above the screen. The frames go
  // through lib/reel-gate.ts now, which lets them reach the state only while
  // any of the window is in view and hands over the one it held back the moment
  // it returns. `show` is what the reel is given, below; an effect event because
  // that is the one function the effect may use without listing, and `[K]` there
  // has to stay the only thing that restarts the reel.
  const [gate] = useState(() => reelGate(setFrame));
  const show = useEffectEvent((frame: ReelFrame) => gate.show(frame));
  // A ref callback and not an effect on a ref: the still kit's window and the
  // live kit's are two elements, because `K.Config` changes type when `motion`
  // arrives and everything under it is mounted again. An observer set up once
  // would be left watching the one that was taken out of the page, which is
  // never in view, and the reel would not play at all.
  const panel = useCallback(
    (el: HTMLDivElement | null) => {
      // No observer, no report: the gate stays open and the reel plays as it did.
      if (!el || typeof IntersectionObserver === "undefined") return;
      const io = new IntersectionObserver((entries) => gate.seen(entries[entries.length - 1].isIntersecting));
      io.observe(el);
      return () => io.disconnect();
    },
    [gate],
  );
  // The window is drawn with the still kit until `motion` has arrived, which is
  // after the page's links work rather than before them — see
  // components/still-motion.tsx. The still kit draws the reel's first beat,
  // so when `motion` arrives nobody sees the swap. When it settles instead
  // (reduced motion, or a chunk that failed or stalled) the swap is seen: the
  // window jumps from that first beat straight to the reel's last frame, below.
  //
  // Held, with nothing fetched, for as long as this window is on a page hidden
  // from a returning student — see lib/hero-hold.ts. Let go of, it loads or
  // settles as it would have on mount, with the wait counted from then.
  const K = useMotionKit(heroHeld(settled, reader));
  // The panel used to keep its own timers, which is how it came to be the one
  // piece of motion on this page that never asked. `K.Config` below covers
  // what Framer animates; a loop rewriting state every nine seconds isn't that,
  // so a visitor with reduced motion turned on had no way to stop the hero
  // restarting itself for as long as they stayed. The schedule and the question
  // both live in lib/preview-reel.ts now, which is why there is nothing to pass
  // here — see its header. It starts once the live kit is in, so the first
  // change of beat is one that animates rather than a jump cut on the still one.
  // When the kit settles instead — reduced motion, or a `motion` download that
  // failed or stalled — the window goes straight to the finished pack, which is
  // the reel's own last frame: waiting on the chunk used to leave it blank.
  useEffect(() => startDrawing(K, () => playReel({ show }), () => show(REEL_END)), [K]);

  const steps = [t("landing.preview.step1"), t("landing.preview.step2"), t("landing.preview.step3")];
  const cards = [
    { q: t("landing.preview.c1q"), a: t("landing.preview.c1a") },
    { q: t("landing.preview.c2q"), a: t("landing.preview.c2a") },
    { q: t("landing.preview.c3q"), a: t("landing.preview.c3a") },
    { q: t("landing.preview.c4q"), a: t("landing.preview.c4a") },
  ];
  const statusLabel =
    phase <= 0
      ? t("landing.preview.ready")
      : phase === 1
        ? t("landing.preview.readingNotes")
        : t("landing.preview.packGenerated");
  const dot = phase >= 2 ? S.primary : phase === 1 ? S.accent : S.muted;
  const enter = { initial: { opacity: 0, y: 6 }, animate: { opacity: 1, y: 0 }, exit: { opacity: 0 } };

  return (
    <K.Config reducedMotion="user" transition={{ duration: 0.24, ease: EASE }}>
      <div ref={panel} aria-hidden className="overflow-hidden" style={{ background: S.surface, border: LINE, borderRadius: "var(--r-panel)" }}>
        <div
          className="mono flex items-center justify-between px-4 py-2.5 text-[11px]"
          style={{ borderBottom: LINE, color: S.muted }}
        >
          <span {...fpText("landing.preview.newPack")}>{t("landing.preview.newPack")}</span>
          <span className="inline-flex items-center gap-1.5" style={{ color: phase >= 2 ? S.primary : S.muted }}>
            <span className="h-1.5 w-1.5 rounded-full" style={{ background: dot }} />
            {/* Its own span for the first-paint script, which marks only the
                first beat: that is the one in the HTML. */}
            <span {...(phase <= 0 ? fpText("landing.preview.ready") : {})}>{statusLabel}</span>
          </span>
        </div>
        <div className="grid sm:grid-cols-[minmax(0,5fr)_minmax(0,7fr)]" style={{ minHeight: "22rem" }}>
          <div className="border-b p-4 sm:border-b-0 sm:border-r sm:p-5" style={{ borderColor: S.border }}>
            <p className="label" {...fpText("landing.preview.yourNotes")}>{t("landing.preview.yourNotes")}</p>
            <p className="mt-2 text-[13px] leading-relaxed" style={{ color: phase === 1 ? S.muted : S.text }} {...fpText("landing.preview.notesSample")}>
              {t("landing.preview.notesSample")}
            </p>
            <div className="mt-3 space-y-1.5">
              {[92, 78, 85, 60].map((w) => (
                <div key={w} className="h-2 rounded-full" style={{ width: `${w}%`, background: S.border }} />
              ))}
            </div>
            <K.Presence>
              {phase === 1 && (
                <K.P
                  key="processed"
                  {...enter}
                  className="mt-4 inline-flex items-center gap-1.5 text-[11px]"
                  style={{ color: S.primary }}
                >
                  <span className="h-1.5 w-1.5 rounded-full" style={{ background: S.primary }} />
                  {t("landing.preview.notesProcessed")}
                </K.P>
              )}
            </K.Presence>
          </div>
          <div className="p-4 sm:p-5">
            <K.Presence mode="wait">
              {phase < 2 ? (
                <K.Div key="waiting" {...enter} className="space-y-2.5">
                  <div className="h-3 w-24 rounded-full" style={{ background: S.border }} />
                  {[100, 88, 94, 70, 82].map((w) => (
                    <div key={w} className="h-2 rounded-full" style={{ width: `${w}%`, background: S.border }} />
                  ))}
                </K.Div>
              ) : phase === 2 ? (
                <K.Div key="guide" {...enter}>
                  <p className="label">{t("landing.preview.studyGuide")}</p>
                  <ol className="rows mt-2" style={{ borderTop: LINE, borderBottom: LINE }}>
                    {steps.slice(0, stepCount).map((step, i) => (
                      <K.Li
                        key={step}
                        {...enter}
                        className="flex items-baseline gap-3 py-2.5 text-[13px]"
                        style={{ color: S.text }}
                      >
                        <span className="mono tnum text-[11px]" style={{ color: S.primary }}>
                          {String(i + 1).padStart(2, "0")}
                        </span>
                        {step}
                      </K.Li>
                    ))}
                  </ol>
                </K.Div>
              ) : (
                <K.Div key="cards" {...enter}>
                  <p className="label">{t("landing.preview.flashcards")}</p>
                  <div className="mt-2 grid grid-cols-2 gap-2">
                    {cards.slice(0, cardCount).map((card) => (
                      <K.Div
                        key={card.q}
                        {...enter}
                        className="rounded-lg p-3"
                        style={{ background: S.bg, border: LINE }}
                      >
                        <p className="text-[12px] font-medium leading-snug" style={{ color: S.text }}>
                          {card.q}
                        </p>
                        <p className="mt-1.5 text-[11px] leading-snug" style={{ color: S.muted }}>
                          {card.a}
                        </p>
                      </K.Div>
                    ))}
                  </div>
                  {cardCount >= 4 && (
                    <K.P
                      key="saved"
                      {...enter}
                      className="mt-3 inline-flex items-center gap-1.5 text-[11px]"
                      style={{ color: S.primary }}
                    >
                      <Icon name="check" aria-hidden size={12} weight={2.25} />
                      {t("landing.preview.packSaved")}
                    </K.P>
                  )}
                </K.Div>
              )}
            </K.Presence>
          </div>
        </div>
      </div>
    </K.Config>
  );
}

function ComparisonTable() {
  const { t } = useI18n();
  const Cell = ({ on, hero }: { on: boolean; hero?: boolean }) => (
    <td className="px-4 py-3.5 text-center" style={hero ? { background: TINT } : undefined}>
      {on ? (
        <Icon
          name="check"
          weight={2.25}
          aria-hidden
          size={16}
          color={hero ? "var(--primary)" : "var(--accent)"}
          style={{ display: "inline" }}
        />
      ) : (
        // No fade. This mark is the whole content of the cell — it is what
        // says the competitor does not have the row — and at 0.5 it sat at
        // 2.25:1 where WCAG 1.4.11 asks 3:1 of a graphic that carries meaning.
        <Icon name="minus" aria-hidden size={14} color="var(--muted)" style={{ display: "inline" }} />
      )}
      {/* The mark being the whole content of the cell cuts both ways: it is
          also the whole content for a reader who gets no pixels, and an <svg>
          with no name is nothing at all. Every one of these cells read as
          empty, so the table that exists to say how Stydra differs said, to a
          screen reader, only that ten features exist. */}
      <span className="sr-only">{t(on ? "landing.comparison.has" : "landing.comparison.lacks")}</span>
    </td>
  );
  return (
    <div className="relative rounded-xl overflow-x-auto" tabIndex={0} style={{ border: LINE }}>
      <table className="w-full min-w-[560px] text-sm">
        <caption className="sr-only">{t("landing.comparison.title")}</caption>
        <thead>
          <tr style={{ borderBottom: LINE }}>
            <th scope="col" className="label px-4 py-3 text-left">
              {t("landing.comparison.capability")}
            </th>
            <th scope="col" className="px-4 py-3 text-center text-sm font-semibold" style={{ background: TINT, color: S.primary }}>
              Stydra
            </th>
            {RIVALS.map((rival) => (
              <th key={rival.name} scope="col" className="label px-4 py-3 text-center">
                {rival.name}
              </th>
            ))}
          </tr>
        </thead>
        <tbody className="rows">
          {CAPABILITIES.map((capability) => (
            <tr key={capability}>
              <th scope="row" className="px-4 py-3.5 text-left font-medium" style={{ color: S.text }}>
                {t(`landing.comparison.${capabilityKey(capability)}`)}
              </th>
              <Cell on hero />
              {RIVALS.map((rival) => (
                <Cell key={rival.name} on={rivalHas(rival, capability)} />
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function Tool({ icon, title, desc, children }: { icon: IconName; title: string; desc: string; children: ReactNode }) {
  return (
    <div className="grid gap-6 py-9 sm:grid-cols-[minmax(0,1fr)_auto] sm:items-center sm:gap-12">
      <div className="max-w-[var(--measure)]">
        <h3 className="flex items-center gap-2.5 text-lg font-semibold" style={{ color: S.text }}>
          <Icon name={icon} aria-hidden size={18} color="var(--primary)" />
          {title}
        </h3>
        <p className="mt-2 text-[15px] leading-relaxed" style={{ color: S.prose }}>
          {desc}
        </p>
      </div>
      {children}
    </div>
  );
}

function DiffRow({ title, body, them }: { title: string; body: string; them: string }) {
  return (
    <div className="grid gap-3 py-7 sm:grid-cols-[minmax(0,1fr)_16rem] sm:gap-10">
      <div>
        <h3 className="text-lg font-semibold" style={{ color: S.text }}>
          {title}
        </h3>
        <p className="mt-2 max-w-[var(--measure)] text-[15px] leading-relaxed" style={{ color: S.prose }}>
          {body}
        </p>
      </div>
      <p className="flex items-start gap-2 text-sm leading-relaxed sm:pt-1" style={{ color: S.muted }}>
        <Icon name="minus" aria-hidden size={14} className="mt-1 shrink-0" />
        {them}
      </p>
    </div>
  );
}

function ProofColumn({ title, body }: { title: string; body: string }) {
  return (
    <div className="pt-5" style={{ borderTop: LINE }}>
      <h3 className="text-base font-semibold" style={{ color: S.text }}>
        {title}
      </h3>
      <p className="mt-2 text-sm leading-relaxed" style={{ color: S.prose }}>
        {body}
      </p>
    </div>
  );
}

// No plan is sold on a trial (TRIAL_DAYS in lib/plan.ts is all zeros), so the
// cards carry no trial badge. tests/trial-length.test.ts holds this page to
// that table: reintroducing a trial means rebuilding the badge, not just
// raising a number.
/**
 * The launch discount, on the card that sells the plan it applies to. The
 * amount is lib/plan.ts's price through lib/checkout.ts's percent, swapped into
 * the translator's own label — never typed — and the whole line disappears when
 * the discount is switched off. The sentence is /upgrade's, so both pages quote
 * the offer in one voice.
 */
const firstMonthNote = (t: TFn, usd: number, label: string): string | null => {
  const first = launchPriceLabel(usd, label);
  return first ? t("upgrade.firstMonth", { first, percent: DISCOUNT_PERCENT }) : null;
};

const buildPlans = (t: TFn) => [
  {
    name: t("landing.pricing.freeName"),
    price: t("landing.pricing.priceFree"),
    period: t("landing.pricing.forever"),
    desc: t("landing.pricing.freeDesc"),
    // The first pack is built at Pro's size, so the Free column's per-pack
    // number is not the first thing a new account sees. Said under the price
    // rather than left for the reader to discover as a surprise on pack two.
    note: t("landing.pricing.freeFirstPack", { cards: PLAN_CARDS.pro }),
    yearly: null,
    href: signupPath(),
    features: [
      t("landing.pricing.freeF1"),
      t("landing.pricing.freeF2"),
      t("landing.pricing.freeF3"),
      t("landing.pricing.freeF4"),
      t("landing.pricing.freeF5"),
      t("landing.pricing.freeF6"),
      t("landing.pricing.freeF7"),
      t("landing.pricing.freeF8"),
    ],
    cta: t("landing.pricing.freeCta"),
    highlight: false,
  },
  {
    // Signup first — upgrades happen in-app so the purchase is tied to the
    // account and the webhook can set the plan automatically. The account is
    // made on the way to /upgrade, though, not dropped at onboarding: whoever
    // pressed "Get Pro" came to buy, and the redirect is what remembers it.
    name: t("landing.pricing.proName"),
    price: t("landing.pricing.pricePro"),
    period: t("landing.pricing.perMonth"),
    desc: t("landing.pricing.proDesc"),
    note: firstMonthNote(t, PRICE_USD.pro, t("landing.pricing.pricePro")),
    // The year, under the month — lib/landing-yearly.ts. Null, and nothing is
    // drawn, until a yearly checkout exists to back the sentence up.
    yearly: landingYearly(t("landing.pricing.pricePro")),
    // `billing=monthly` because the month is what this card quotes: a link
    // that names no period opens /upgrade on the year (lib/checkout.ts
    // `openingBilling`), and a reader who pressed "Get Pro" under the monthly
    // price met a card billed once for the whole year, about seven and a half
    // times as much. The year has its own link, the line under the price.
    // tests/billing-through-signup.test.ts.
    href: signupPath("/upgrade?plan=pro&billing=monthly"),
    features: [
      t("landing.pricing.proF1"),
      t("landing.pricing.proF2"),
      t("landing.pricing.proF3"),
      t("landing.pricing.proF4"),
      t("landing.pricing.proF5"),
      t("landing.pricing.proF6"),
    ],
    cta: t("landing.pricing.proCta"),
    highlight: true,
  },
  {
    name: t("landing.pricing.maxName"),
    price: t("landing.pricing.priceMax"),
    period: t("landing.pricing.perMonth"),
    desc: t("landing.pricing.maxDesc"),
    note: null,
    yearly: null,
    // The month, for the same reason as Pro's — and this card has no yearly
    // line at all, so without it a Max buyer landed on a year never quoted.
    href: signupPath("/upgrade?plan=max&billing=monthly"),
    features: [
      t("landing.pricing.maxF1"),
      t("landing.pricing.maxF2"),
      t("landing.pricing.maxF3"),
      t("landing.pricing.maxF4"),
      t("landing.pricing.maxF5"),
      t("landing.pricing.maxF6"),
      t("landing.pricing.maxF7"),
    ],
    cta: t("landing.pricing.maxCta"),
    highlight: false,
  },
];

const buildFaqs = (t: TFn) => LANDING_FAQ.map((f) => ({ q: t(f.qKey), a: t(f.aKey) }));

const buildSubjects = (t: TFn) => Array.from({ length: 18 }, (_, i) => t(`landing.subjects.s${i + 1}`));

export default function Home() {
  const { t, locale, ready } = useI18n();
  // The words app/page.tsx's first-paint script wrote go back to English if
  // the page settles in English after all: the reader's dictionary never
  // arrived. See settleFirstPaint.
  useEffect(() => {
    if (ready) settleFirstPaint(locale);
  }, [ready, locale]);
  const plans = buildPlans(t);
  const faqs = buildFaqs(t);
  const subjects = buildSubjects(t);
  const howSteps: { icon: IconName; title: string; desc: string }[] = [
    { icon: "doc", title: t("landing.how.step1Title"), desc: t("landing.how.step1Desc") },
    { icon: "bolt", title: t("landing.how.step2Title"), desc: t("landing.how.step2Desc") },
    { icon: "calendar", title: t("landing.how.step3Title"), desc: t("landing.how.step3Desc") },
  ];
  const [loggedIn, setLoggedIn] = useState<boolean | null>(null);
  const [user, setUser] = useState<{ id: string; email: string | null; createdAt: string | null } | null>(null);
  /**
   * "We couldn't tell." A third answer, and the only one this page was missing.
   *
   * It is deliberately not a value of `loggedIn`. Everything downstream reads
   * that as a settled verdict — `authAttrFor`, the funnel denominator, which
   * page renders — and an outage is the absence of a verdict. Folding it into
   * `false` is exactly the defect: see `readSession`.
   */
  const [outage, setOutage] = useState(false);
  // Whether a session check has already put the signed-in home on screen.
  const homeUp = useRef(false);
  // The home's own component when its chunk was here before the answer; see `warmHome`.
  const [Home, setHome] = useState((): HomeView | null => null);
  const router = useRouter();
  // Opened from the home-screen icon rather than in a tab — see lib/standalone.
  // Read through the store so the server and the first client render agree
  // ("tab"), and the installed app's answer arrives as a re-render rather than
  // as a hydration mismatch.
  const standalone = useSyncExternalStore(subscribeStandalone, isStandalone, standaloneOnServer);
  const scrolled = useScrolled();
  // The denominator for everything downstream, and only for the visitors it is
  // a denominator of: `loggedIn === false` is this page rendering as the
  // marketing page rather than as the signed-in home below. A returning
  // student's visit is not a landing, and counting it as one deflates every
  // rate measured against it. Null — auth not yet settled — is not false.
  //
  // First-party only. `page_view` has no Meta name; the pixel reports its own
  // PageView from the head script, on its own list of routes.
  useFunnelOnce("page_view", loggedIn === false, { locale });

  // The installed app, and nobody signed in: go to sign-in. The manifest opens
  // the icon at this address, and an iPhone's home-screen app starts with empty
  // storage, so the first launch after Add to Home Screen always arrives here
  // signed out — a student who has an account, looking at "Start free".
  //
  // Declared after the page view above on purpose. Effects run in source order,
  // and that event reads the launch tag off the address this replaces.
  //
  // `replace`, so Back from the sign-in page leaves the app rather than
  // returning to a page whose only act is to send them forward again.
  useEffect(() => {
    if (launchesToSignIn(loggedIn, standalone)) router.replace(loginPath());
  }, [loggedIn, standalone, router]);

  /**
   * Sent here by Lemon Squeezy's confirmation button, `/?upgraded=1`, in a
   * browser where nobody turns out to be signed in — see lib/paid-return-signed-out.ts.
   *
   * Read once, in the initializer, because the effect below takes the
   * parameter out of the address. On the server there is no address and the
   * answer is false; the client's may differ, and nothing is drawn from it
   * until the session check has answered, which is after hydration.
   */
  const [fromCheckout] = useState(() => typeof window !== "undefined" && arrivedFromCheckout(window.location.search));
  const paidReturn = paidReturnSignedOut(fromCheckout, loggedIn, outage);
  // Taken out once the strip is up, so a reload is an ordinary visit. Not
  // before: while the check is running the visitor may be the buyer, signed
  // in, and app/signed-in-home.tsx reads this parameter when it mounts.
  //
  // Declared after the page view and the installed app's redirect, which both
  // read the address as it arrived.
  useEffect(() => {
    if (!paidReturn) return;
    try {
      const once = urlWithoutUpgradedParam(window.location.href);
      if (once) window.history.replaceState(window.history.state, "", once);
    } catch {}
  }, [paidReturn]);

  /**
   * Is anyone signed in — and if we can't find out, say so rather than guess.
   *
   * supabase-js does not throw for a dropped connection here. `getUser()`
   * answers `{ data: { user: null }, error }`, and the old code read only
   * `data`, so every failure of the network arrived looking exactly like a
   * visitor with no account. That is the single worst way for this particular
   * read to be wrong, because this URL is two pages: a returning student on a
   * train, in a lift, on school wifi, got the sales pitch for the product they
   * already pay for, complete with its sign-up buttons.
   *
   * It also quietly spoiled the numbers the advertising is judged on.
   * `useFunnelOnce("page_view", loggedIn === false)` is the landing-page
   * denominator, and `false` is what an outage wrote — so returning students
   * were being counted as fresh landings, deflating every rate measured
   * against them.
   *
   * `AuthSessionMissingError` is not an outage; it is the answer "nobody",
   * which is what `isSessionOutage` exists to tell apart, and it is the
   * ordinary case on this page. So the divergence is narrow: a real outage
   * *and* a token in this browser saying somebody was signed in here. A
   * first-time visitor whose request to the auth server failed still gets the
   * marketing page, which is the right page for them and the one this site is
   * bought traffic for.
   */
  const readSession = useCallback(async () => {
    setOutage(false);
    // A browser holding no token has no session for `getUser()` to find, and
    // asking cost this page the 58 KB auth chunk plus a round trip before the
    // `page_view` above could count the visit. So a visitor lib/auth-hint
    // reads as "out" is settled from storage, with no network — the same call
    // app/loading-wrapper.tsx and app/try/page.tsx make. Not while the address
    // is finishing a sign-in: its token is on the way and not in storage yet.
    //
    // The one reader this gets wrong is a browser whose storage refuses writes,
    // where supabase-js keeps the session in memory and no key appears. A
    // student there who taps the logo back to this page gets the marketing
    // copy, and its sign-in links reach /auth, which finds that session and
    // sends them on — a detour, where the shell's version of the same guess
    // was a loop (see its gate in app/loading-wrapper.tsx).
    const finishingSignIn = addressCarriesSignIn();
    if (authHint() === "out" && !finishingSignIn) {
      setLoggedIn(false);
      return;
    }
    try {
      // A browser holding a token is, nearly always, a student about to see the
      // signed-in home, and that home was three waits in a row: this check,
      // then its chunk, then its five reads. None of the last two needs the
      // first one's answer to start — the chunk needs nothing, and the reads
      // need the id the stored session already holds — so the chunk leaves now,
      // the reads leave as soon as it is here (they are written in it), and
      // the home takes what was read when it mounts (lib/home-reads.ts). The
      // check is still what decides which page renders; a token the server
      // refuses still ends below, and what was read for it is never shown.
      //
      // Only for the first look. A re-read while the home is up (another tab
      // wrote the token) mounts nothing, so there is nobody to take the reads.
      //
      // Both imports are allowed to fail: without them this is the check it
      // was, and the home fetches its own chunk and reads for itself.
      const early = authHint() === "in" && !homeUp.current;
      const warm = early ? warmHome() : null;
      const [supabase, home] = await Promise.all([
        loadSupabase(),
        early ? import("@/lib/home-reads").then((m) => m, () => null) : null,
      ]);
      // Either the client itself, or the same question asked through
      // `startHomeSession`, which starts the reads beside it and shares the
      // answer with the shell — see lib/home-reads.ts.
      const session = home && warm ? home.startHomeSession(supabase, warm) : supabase;
      const { data, error } = await session.auth.getUser();
      if (!data.user) {
        if (isSessionOutage(error) && authHint() === "in") {
          console.error("[home] session check failed:", error);
          setOutage(true);
          return;
        }
        setLoggedIn(false);
        return;
      }
      // Somebody is signed in, so the home is what renders next and its chunk
      // is the only thing left to wait for. Waiting here costs what the lazy
      // boundary would have waited, less its fallback (see `warmHome`); a re-read
      // while the home is up changes nothing, or the home would mount again.
      if (warm) {
        await warm;
        const view = homeNow;
        if (view) setHome(() => view);
      }
      homeUp.current = true;
      setUser({ id: data.user.id, email: data.user.email ?? null, createdAt: data.user.created_at });
      setLoggedIn(true);
    } catch (error) {
      // The other channel. supabase-js returns its own errors, but the module
      // has to arrive over the network first and `loadSupabase` can reject —
      // the same event to the person looking at the page, so the same answer.
      console.error("[home] session check failed:", error);
      if (authHint() === "in") {
        setOutage(true);
        return;
      }
      setLoggedIn(false);
    }
  }, []);

  useEffect(() => {
    // Dev-only design preview: /?mockhome renders the logged-in home with sample
    // data so the layout can be inspected without auth (stripped from prod builds).
    // signed-in-home.tsx reads the same flag and seeds itself, so the id here is
    // never dereferenced.
    if (process.env.NODE_ENV === "development" && new URLSearchParams(window.location.search).has("mockhome")) {
      // eslint-disable-next-line react-hooks/set-state-in-effect -- dev-only preview seed, stripped from prod builds
      setUser({ id: "mock", email: null, createdAt: null });
      setLoggedIn(true);
      return;
    }
    // Awaited, not statically imported. This is the page a first-time visitor
    // from search or an ad lands on, and it used to spend 60 KB over the wire
    // on an auth SDK before it could become interactive — to establish that
    // the visitor has no account.
    //
    // One question only: is anyone signed in? Their packs, streak and plan are
    // signed-in-home.tsx's business, and answering this fast is what lets that
    // chunk start downloading.
    void readSession();
    // A visitor settled from storage never created the client, so nothing is
    // listening for a sign-in in another tab. `storage` fires here when that
    // tab writes the token — the same write the hint reads — and from then on
    // this page does want the real session. app/loading-wrapper.tsx, which
    // draws the chrome around this page, re-reads on the same event, and the
    // two would otherwise disagree about who is here.
    return subscribeAuthHint(() => {
      if (authHint() === "in") void readSession();
    });
  }, [readSession]);

  // Tell the pre-hydration hint in app/layout.tsx what turned out to be true.
  // It guesses from a token in localStorage, which can be expired, revoked, or
  // (after the sign-out button in signed-in-home.tsx) gone. One effect covers
  // every way `loggedIn` settles, so the guess can never outlive the answer.
  //
  // It also covers the state before `loggedIn` settles, and that is not the
  // same as leaving the attribute alone. This page is reached by client-side
  // navigation as often as by a document load — the logo in every signed-in
  // header is a <Link href="/"> — and on those there is no second run of the
  // script, so whatever the attribute says is the answer to a question asked in
  // some earlier document. Sign in at /auth and that answer is "out". See
  // authAttrFor: unknown re-asks the storage rather than inheriting.
  useEffect(() => {
    document.documentElement.setAttribute("data-auth", authAttrFor(loggedIn));
  }, [loggedIn]);

  // No `return null` while auth is unknown. `loggedIn` starts null and only the
  // effect above resolves it, so on the server it is ALWAYS null — this page
  // shipped an empty <body> to every crawler and to every first-time visitor,
  // while page.tsx next door advertised FAQPage and SoftwareApplication markup
  // describing copy that wasn't in the HTML at all.
  //
  // Unknown now renders the marketing page. That's the right answer for a
  // crawler and for a visitor who turns out to be signed out; a visitor who
  // turns out to be signed in never sees it, because the data-auth hint keeps
  // it hidden until this component knows which page it's showing.

  /**
   * Nothing is known, and the page cannot honestly draw either of its two
   * faces. The marketing page would be a lie to the person holding the token,
   * and the signed-in home has no data to draw. So: the header they already
   * recognise, the banner that says the read failed, and a button.
   *
   * `data-auth` is left alone here. `authAttrFor(null)` re-asks storage and
   * answers "in", which is what keeps the marketing page hidden — this screen
   * renders in its place rather than on top of it.
   */
  if (outage) {
    return (
      <div className="min-h-screen font-sans" style={{ background: S.bg, color: S.text }}>
        <div className="mx-auto flex max-w-md flex-col items-center px-6 pt-24 text-center">
          <NavLogo size={40} eager />
          <span className="font-display mt-3 text-lg font-bold" style={{ color: S.text }}>
            Stydra
          </span>
          <div className="w-full">
            <LoadFailed onRetry={() => void readSession()} />
          </div>
        </div>
      </div>
    );
  }

  if (loggedIn && user) {
    return Home
      ? <Home userId={user.id} userEmail={user.email} accountCreated={user.createdAt} />
      : <SignedInHome userId={user.id} userEmail={user.email} accountCreated={user.createdAt} />;
  }

  // The installed app never draws the marketing page: by here it is either
  // still asking who is signed in, or has found nobody and is on its way to
  // /auth (the effect above). An empty frame in the page's own colour is what
  // the stylesheet already leaves a signed-in student looking at while their
  // session loads, and what the rule below left this one looking at before
  // hydration — so nothing changes on screen when React takes over.
  if (standalone) {
    return <div className="min-h-screen" style={{ background: S.bg }} aria-busy="true" />;
  }

  // data-anon-home is what globals.css hides while the auth hint says a
  // returning user is signed in. It stays in the HTML either way, which is the
  // whole point: crawlers read the DOM, not the stylesheet.
  //
  // Every word of the bar and the hero carries an fp mark, so the script
  // app/page.tsx inlines can write the reader's language into them before
  // hydration (lib/i18n/first-paint.ts). `lang` the same way: the script sets
  // the reader's here, and React writes the page's once ready.
  return (
    <div
      data-anon-home
      className="min-h-screen font-sans overflow-x-clip"
      style={{ background: S.bg, color: S.text, "--font-mono": SYSTEM_MONO } as CSSProperties}
      lang={ready ? locale : undefined}
      {...fpLang()}
    >
      {/* Before React is awake, the stylesheet is the only thing that can keep
          this page unpainted in the installed app — see the constant. `href`
          and `precedence` have React lift it into <head>, so the markup of
          this <div> is what it was. */}
      <style href="standalone-signed-out-hold" precedence="default">
        {STANDALONE_SIGNED_OUT_HOLD_CSS}
      </style>
      {/* Someone who just paid, in a browser that is not signed in to the
          account the plan went onto (lib/paid-return-signed-out.ts).

          Laid over the header rather than put in the flow. It arrives after
          the session check, which is after first paint, and anything in the
          flow would push the hero down under the reader's thumb — at 320x568
          the hero's two buttons end 24px above the fold, so there is no room
          to push into. Over the header it moves nothing: the bar is 56px, the
          hero's own top padding is 48px more, and the one link a person who
          paid needs from that bar is in the strip. `absolute`, not `fixed`,
          so it scrolls away with the top of the page and the sticky bar is
          back for the rest of it. */}
      {paidReturn && (
        <div
          role="status"
          data-paid-return
          className="safe-top absolute inset-x-0 top-0 z-[60]"
          style={{ background: S.surface, borderBottom: `1px solid ${S.border}`, color: S.text }}
        >
          <div className="mx-auto flex min-h-14 max-w-6xl items-center gap-3 px-4 py-1.5 sm:min-h-16 sm:px-6">
            <p className="min-w-0 flex-1 text-[13px] leading-snug sm:text-sm">{t("home.paidSignedOut")}</p>
            <Link
              href={signInHref(PAID_RETURN_HOME)}
              className="inline-flex min-h-11 min-w-11 shrink-0 items-center justify-center whitespace-nowrap px-2 text-sm font-semibold underline underline-offset-4"
              style={{ color: S.primary }}
            >
              {t("landing.nav.login")}
            </Link>
          </div>
        </div>
      )}
      <nav
        className="sticky top-0 z-50 safe-top"
        style={{
          background: scrolled ? "color-mix(in srgb, var(--bg) 88%, transparent)" : S.bg,
          borderBottom: `1px solid ${scrolled ? S.border : "transparent"}`,
          backdropFilter: scrolled ? "blur(12px)" : undefined,
          WebkitBackdropFilter: scrolled ? "blur(12px)" : undefined,
          transition: "background-color var(--dur-base) var(--ease-out), border-color var(--dur-base) var(--ease-out)",
        }}
      >
        <div className="mx-auto flex h-14 max-w-6xl items-center gap-2 px-4 sm:h-16 sm:gap-3 sm:px-6">
          {/* 30px tall: the mark and the wordmark's line. The tall hit area
              makes that 54 inside the 56px bar, and the box doesn't move.

              The wordmark is the one thing in this row that gives way. The
              language picker, the login link and the demo button never wrap
              or shrink, and in Spanish they are 12px wider than a 360px
              phone has left beside "Stydra" (52px at 320; French, Japanese,
              Sinhala and German run out below 360 too), which pushed the
              demo button off the right edge. So the link may shrink, down to
              the mark, and the inner row wraps: the moment it is a pixel
              narrower than mark + gap + word, the word drops to a second
              line that the 30px `overflow-hidden` box does not show. All or
              nothing, never half a word, and no script measures anything, so
              it is right on the first frame whichever language the
              first-paint script wrote. The clip is on the inner span, not
              the link: the link's `::after` is its 54px hit area. The word
              stays in the markup, so the link is still named Stydra.

              The word's box is 58px whichever font draws it. The row wraps
              on that box's width, and "Stydra" is 52.7px in the fallback
              font and 57.3 in Bricolage: left to its own width the word fit
              a French 360px bar by 0.7px, painted, and vanished 4.6px wider
              when the font landed (Portuguese at 320 and Spanish at 384
              too). Reserved, the answer is the same on the first frame and
              the last. 58 and not more: Spanish at 390 has 2px to spare. */}
          <Link href="/" className="relative tap tap-tall flex min-w-[30px] shrink items-center">
            <span className="flex h-[30px] min-w-0 flex-wrap content-start items-center gap-x-2 overflow-hidden">
              <NavLogo size={30} eager />
              <span className="min-w-[58px] whitespace-nowrap font-display text-lg font-bold" style={{ color: S.text }}>
                Stydra
              </span>
            </span>
          </Link>
          <div className="ml-6 hidden items-center gap-6 text-sm font-medium lg:flex" style={{ color: S.muted }}>
            <a href="#how" className="relative tap transition-colors hover:opacity-80" {...fpText("landing.nav.howItWorks")}>
              {t("landing.nav.howItWorks")}
            </a>
            <a href="#toolkit" className="relative tap transition-colors hover:opacity-80" {...fpText("landing.nav.toolkit")}>
              {t("landing.nav.toolkit")}
            </a>
            <a href="#pricing" className="relative tap transition-colors hover:opacity-80" {...fpText("landing.nav.pricing")}>
              {t("landing.nav.pricing")}
            </a>
            <a href="#faq" className="relative tap transition-colors hover:opacity-80" {...fpText("landing.nav.faq")}>
              {t("landing.nav.faq")}
            </a>
          </div>
          {/* The phone gets the three things a stranger needs from a header: the
              name, the demo, and the way back in for an account that already
              exists. The theme picker is a preference nobody arrives to set, so
              it waits for a screen with room; signup is one tap into the demo. */}
          <div className="ml-auto flex items-center gap-1 sm:gap-2">
            <LanguageSelector firstPaint />
            <div className="hidden sm:block">
              <ThemePicker />
            </div>
            <Link
              href={loginPath()}
              className="relative tap whitespace-nowrap px-2 py-2 text-sm font-medium sm:px-3"
              style={{ color: S.text }}
              {...fpText("landing.nav.login")}
            >
              {t("landing.nav.login")}
            </Link>
            <Link
              href={signupPath()}
              className="relative tap hidden whitespace-nowrap px-3 py-2 text-sm font-medium md:block"
              style={{ color: S.text }}
              {...fpText("landing.nav.getStarted")}
            >
              {t("landing.nav.getStarted")}
            </Link>
            {/* The demo, and the one filled button in the header. `py-2`
                alone drew it 35px tall — `.btn-glow`'s own line-height
                undercuts the one `text-sm` brings — so the floor is stated
                rather than hoped for; the bar is 56px and has the room. */}
            <Link href="/try" className="btn-glow inline-flex min-h-11 items-center whitespace-nowrap px-3 py-2 text-sm sm:px-4" {...fpText("landing.nav.tryShort")}>
              {t("landing.nav.tryShort")}
            </Link>
          </div>
        </div>
      </nav>

      <main id="main" tabIndex={-1}>
        <section aria-label={t("landing.hero.eyebrow")} {...fpLabel("landing.hero.eyebrow")} className="mx-auto max-w-6xl px-6 pb-16 pt-12 sm:pb-24 sm:pt-20">
          <div className="grid items-center gap-12 lg:grid-cols-12 lg:gap-10">
            <div className="lg:col-span-6">
              <p className="mb-4 text-sm font-semibold" style={{ color: S.primary }} {...fpText("landing.hero.eyebrow")}>
                {t("landing.hero.eyebrow")}
              </p>
              <h1
                className="font-display text-[2.5rem] font-bold leading-[1.04] sm:text-5xl lg:text-[3.5rem]"
                style={{ color: S.text }}
              >
                {/* Each part in its own span, so the first-paint script can
                    write each one: it replaces an element's whole text. */}
                <span {...fpText("landing.hero.titleLine1")}>{t("landing.hero.titleLine1")}</span>
                <br />
                <span {...fpText("landing.hero.titleStart")}>{t("landing.hero.titleStart")}</span>
                <span style={{ color: S.primary }} {...fpText("landing.hero.titleHighlight")}>{t("landing.hero.titleHighlight")}</span>
              </h1>
              <p className="mt-6 max-w-[var(--measure)] text-lg leading-relaxed" style={{ color: S.prose }} {...fpText("landing.hero.subtitle")}>
                {t("landing.hero.subtitle")}
              </p>
              {/* The demo leads and signup follows: a stranger sees the
                  product work on their own notes before being asked for an
                  email. tests/demo-reachable.test.ts holds both buttons here. */}
              <div className="mt-8 flex flex-col gap-3 sm:flex-row">
                <Link
                  href="/try"
                  className="btn-glow inline-flex items-center justify-center gap-2 px-5 py-3 text-base"
                >
                  <span {...fpText("landing.hero.ctaSecondary")}>{t("landing.hero.ctaSecondary")}</span>
                  <Icon name="arrowRight" aria-hidden size={16} weight={2.25} />
                </Link>
                <Link
                  href={signupPath()}
                  className="btn-ghost inline-flex items-center justify-center px-5 py-3 text-base"
                  {...fpText("landing.hero.ctaPrimary")}
                >
                  {t("landing.hero.ctaPrimary")}
                </Link>
              </div>
              <p className="mt-4 text-sm" style={{ color: S.muted }} {...fpText("landing.hero.reassurance")}>
                {t("landing.hero.reassurance")}
              </p>
              {/* The third road out of the hero, and deliberately the quiet
                  one: a text link, not a third button. It is for the visitor
                  who won't paste anything until they've seen what comes back —
                  the only one of the three who is asked for nothing at all, not
                  even notes. See app/example/page.tsx. */}
              <p className="mt-2 text-sm">
                <Link href="/example" className="underline underline-offset-4" style={{ color: S.muted }} {...fpText("example.heroLink")}>
                  {t("example.heroLink")}
                </Link>
              </p>
            </div>
            <div className="lg:col-span-6">
              <AppPreview settled={loggedIn} />
              <p className="tnum mt-3 flex flex-wrap items-center gap-x-5 gap-y-1 text-xs" style={{ color: S.muted }}>
                <span className="inline-flex items-center gap-1.5">
                  <Icon name="clock" aria-hidden size={13} />
                  <span {...fpText("landing.badges.generate")}>{t("landing.badges.generate")}</span>
                </span>
                <span className="inline-flex items-center gap-1.5">
                  <Icon name="flame" aria-hidden size={13} />
                  <span {...fpText("landing.badges.streak")}>{t("landing.badges.streak")}</span>
                </span>
              </p>
            </div>
          </div>
        </section>

        <div aria-hidden className="marquee-mask overflow-hidden" style={{ borderTop: LINE, borderBottom: LINE }}>
          <div className="flex w-max gap-10 whitespace-nowrap py-3" style={{ animation: "marqueeX 60s linear infinite" }}>
            {[...subjects, ...subjects].map((subject, i) => (
              <span key={i} className="text-sm" style={{ color: S.muted }}>
                {subject}
              </span>
            ))}
          </div>
        </div>

        {/* `id="how"` is on this wrapper because it is the only thing here
            that is in the layout at every width. Both of the things inside it
            are conditional: the scrubbed story is `display:none` below 1024px
            and under reduced motion, and the rows are `display:none` from
            1024px up unless reduced motion is on. The footer's "How it works"
            link is shown at every width, so an anchor on either one is dead for the
            half of the visitors reading at the other breakpoint — they tap it,
            the URL gains `#how`, and the page does not move. Smooth scrolling
            means there isn't even a jump to explain it. An element with no box
            is not somewhere a browser can scroll to; a section always has one.

            The eyebrow string is the section's accessible name now rather than
            a line of tracked capitals above the heading. It still names the
            section for a screen reader, and every other section on this page
            gives its own eyebrow the same job. */}
        <section id="how" aria-label={t("landing.how.eyebrow")} className="scroll-mt-20">
          {/* Reduced motion is answered in CSS rather than in a hook. The hook
              reads the setting only in the browser, so the server always sent
              the scroll story and hydration tore it out again for exactly the
              visitors who had asked for less happening on screen; a media
              query is right in the first frame. It also means the story never
              has a box for them, which is what keeps it from fetching `motion`
              at all — see components/ScrollStory.tsx. */}
          <div id="how-desktop" className="relative z-10 hidden lg:block lg:motion-reduce:hidden">
            <ScrollStory />
          </div>
          <div className="rise mx-auto max-w-6xl px-6 py-20 sm:py-24 lg:hidden lg:motion-reduce:block">
            <div className="grid gap-10 lg:grid-cols-12 lg:gap-12">
              <SectionHead title={t("landing.how.title")} lede={t("landing.how.desc")} />
              <ol className="rows lg:col-span-8" style={{ borderTop: LINE, borderBottom: LINE }}>
                {howSteps.map((step, i) => (
                  <li key={step.icon} className="grid grid-cols-[2.5rem_minmax(0,1fr)] gap-4 py-6">
                    <span className="mono tnum pt-1.5 text-xs" style={{ color: S.primary }}>
                      {String(i + 1).padStart(2, "0")}
                    </span>
                    <div>
                      <h3 className="flex items-center gap-2 text-lg font-semibold" style={{ color: S.text }}>
                        <Icon name={step.icon} aria-hidden size={18} color="var(--primary)" />
                        {step.title}
                      </h3>
                      <p className="mt-2 max-w-[var(--measure)] text-[15px] leading-relaxed" style={{ color: S.prose }}>
                        {step.desc}
                      </p>
                    </div>
                  </li>
                ))}
              </ol>
            </div>
          </div>
        </section>

        <section
          id="toolkit"
          aria-label={t("landing.toolkit.eyebrow")}
          className="rise mx-auto max-w-6xl scroll-mt-20 px-6 py-20 sm:py-24"
        >
          <h2 className="font-display max-w-[16em] text-3xl font-bold leading-[1.08] sm:text-[2.5rem]" style={{ color: S.text }}>
            {t("landing.toolkit.title")}
          </h2>
          <div className="rows mt-10" style={{ borderTop: LINE, borderBottom: LINE }}>
            <Tool icon="calendar" title={t("landing.toolkit.reviewTitle")} desc={t("landing.toolkit.reviewDesc")}>
              <div aria-hidden className="rounded-xl p-4 w-full sm:w-56 shrink-0" style={{ background: S.surface, border: LINE }}>
                <p className="label">{t("landing.toolkit.dueToday")}</p>
                <ul className="rows mt-2 text-[12px]" style={{ color: S.text }}>
                  <li className="flex items-center justify-between py-1.5">
                    <span>{t("landing.toolkit.duePack1")}</span>
                    <span className="mono tnum" style={{ color: S.muted }}>
                      8
                    </span>
                  </li>
                  <li className="flex items-center justify-between py-1.5">
                    <span>{t("landing.toolkit.duePack2")}</span>
                    <span className="mono tnum" style={{ color: S.muted }}>
                      5
                    </span>
                  </li>
                  <li className="flex items-center justify-between py-1.5">
                    <span>{t("landing.toolkit.duePack3")}</span>
                    <span className="mono tnum" style={{ color: S.muted }}>
                      3
                    </span>
                  </li>
                </ul>
                <div
                  className="mt-3 flex items-center justify-between rounded-lg px-3 py-2 text-[12px] font-semibold"
                  style={{ background: S.primary, color: S.primaryDark }}
                >
                  {t("landing.toolkit.reviewCards")}
                  <Icon name="arrowRight" aria-hidden size={12} weight={2.25} />
                </div>
              </div>
            </Tool>
            <Tool icon="chat" title={t("landing.toolkit.tutorTitle")} desc={t("landing.toolkit.tutorDesc")}>
              <div aria-hidden className="w-full shrink-0 space-y-2 text-[12px] sm:w-64">
                <p className="ml-8 rounded-lg px-3 py-2" style={{ background: TINT, color: S.text }}>
                  {t("landing.toolkit.demoQ1")}
                </p>
                <p className="mr-8 rounded-lg px-3 py-2" style={{ background: S.surface, border: LINE, color: S.prose }}>
                  {t("landing.toolkit.demoA1")}
                </p>
                <p className="ml-8 rounded-lg px-3 py-2" style={{ background: TINT, color: S.text }}>
                  {t("landing.toolkit.demoQ2")}
                </p>
              </div>
            </Tool>
            <Tool icon="quiz" title={t("landing.toolkit.quizTitle")} desc={t("landing.toolkit.quizDesc")}>
              <div aria-hidden className="w-full shrink-0 text-[12px] sm:w-64">
                <div
                  className="flex items-center gap-2 rounded-lg px-3 py-2"
                  style={{
                    background: "color-mix(in srgb, #EF4444 10%, transparent)",
                    border: "1px solid color-mix(in srgb, #EF4444 35%, transparent)",
                    color: S.text,
                  }}
                >
                  <Icon name="x" aria-hidden size={14} weight={2.25} color="#EF4444" />
                  <span className="sr-only">{t("quiz.answerWrong")}</span>
                  {t("landing.toolkit.demoWrong")}
                </div>
                <p className="mt-2 leading-relaxed" style={{ color: S.prose }}>
                  <span className="font-semibold" style={{ color: S.text }}>
                    {t("landing.toolkit.demoWhyLabel")}
                  </span>{" "}
                  {t("landing.toolkit.demoWhy")}
                </p>
              </div>
            </Tool>
            <Tool icon="camera" title={t("landing.toolkit.solverTitle")} desc={t("landing.toolkit.solverDesc")}>
              <div aria-hidden className="w-full shrink-0 rounded-xl p-4 text-[12px] sm:w-64" style={{ background: S.surface, border: LINE }}>
                {/* Laid out when it nears the screen, not with the first one.
                    The ˣ is the only character on / in Geist Mono's latin-ext
                    range, and laying it out is what fetches that file: 15 KB
                    at the highest priority, in the same pipe as the scripts
                    the Start button waits for, for a line four screens down.
                    Deferred, the last of those scripts lands ~330 ms sooner
                    on Slow 4G and Start answers a tap ~230 ms sooner (w31,
                    median of 10 pairs). Since w33 the line is drawn in the
                    device's own mono (SYSTEM_MONO above), which fetches
                    nothing, so the deferral now guards the day a web font
                    comes back to it. Skipped, the line keeps its box (one
                    1.25rem line), so nothing around it moves and a jump to
                    /#pricing lands where it did.
                    The padding and the equal negative margin are ink room,
                    not spacing: content-visibility: auto paints only inside
                    the element's padding box, and the ∫ rises above its
                    20 px line, so without them its top curl was cut off (a
                    bare hook, on every locale). They add nothing to the
                    line's footprint: the margin takes back what the padding
                    adds, on every side.
                    tests/landing-latin-ext-deferred.test.ts. */}
                <p
                  className="mono text-sm"
                  style={{
                    color: S.text,
                    contentVisibility: "auto",
                    containIntrinsicBlockSize: "auto 1.25rem",
                    padding: "0.5rem",
                    margin: "-0.5rem",
                  }}
                >
                  ∫ 2x · eˣ² dx = ?
                </p>
                <p className="mt-2 leading-relaxed" style={{ color: S.prose }}>
                  {t("landing.toolkit.demoHint")}
                </p>
              </div>
            </Tool>
            <Tool icon="headphones" title={t("landing.toolkit.audioTitle")} desc={t("landing.toolkit.audioDesc")}>
              <div
                aria-hidden
                className="flex w-full shrink-0 items-center gap-3 rounded-xl px-4 py-3 sm:w-64"
                style={{ background: S.surface, border: LINE }}
              >
                <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full" style={{ background: S.primary }}>
                  <span
                    className="ml-0.5 h-0 w-0 border-y-[5px] border-l-[8px] border-y-transparent"
                    style={{ borderLeftColor: S.primaryDark }}
                  />
                </span>
                <span className="flex h-6 flex-1 items-end gap-[3px]">
                  {[40, 70, 55, 90, 65, 35, 80, 60, 45, 85, 50, 75, 30, 65, 55].map((h, i) => (
                    <span
                      key={i}
                      className="w-[3px] rounded-full"
                      style={{ height: `${h}%`, background: i < 6 ? S.primary : S.border }}
                    />
                  ))}
                </span>
                <span className="mono tnum text-[11px]" style={{ color: S.muted }}>
                  2:04
                </span>
              </div>
            </Tool>
            <Tool icon="target" title={t("landing.toolkit.weakspotsTitle")} desc={t("landing.toolkit.weakspotsDesc")}>
              <div aria-hidden className="w-full shrink-0 rounded-xl p-4 sm:w-64" style={{ background: S.surface, border: LINE }}>
                <div className="grid grid-cols-5 gap-2">
                  {[3, 1, 2, 1, 0].map((missed, i) => (
                    <div key={i} className="space-y-1">
                      {[0, 1, 2].map((row) => (
                        <span
                          key={row}
                          className="block h-2 w-full rounded-[2px]"
                          style={{ background: row < missed ? "color-mix(in srgb, #EF4444 55%, transparent)" : S.border }}
                        />
                      ))}
                    </div>
                  ))}
                </div>
              </div>
            </Tool>
          </div>
        </section>

        <section aria-label={t("landing.difference.eyebrow")} className="rise mx-auto max-w-6xl px-6 py-20 sm:py-24">
          <div className="grid gap-10 lg:grid-cols-12 lg:gap-12">
            <SectionHead title={t("landing.difference.title")} lede={t("landing.difference.desc")} />
            <div className="rows lg:col-span-8" style={{ borderTop: LINE, borderBottom: LINE }}>
              <DiffRow
                title={t("landing.difference.row1Title")}
                body={t("landing.difference.row1Body")}
                them={t("landing.difference.row1Them")}
              />
              <DiffRow
                title={t("landing.difference.row2Title")}
                body={t("landing.difference.row2Body")}
                them={t("landing.difference.row2Them")}
              />
              <DiffRow
                title={t("landing.difference.row3Title")}
                body={t("landing.difference.row3Body")}
                them={t("landing.difference.row3Them")}
              />
            </div>
          </div>
        </section>

        <section aria-label={t("landing.comparison.eyebrow")} className="rise mx-auto max-w-6xl px-6 py-20 sm:py-24">
          <h2 className="font-display max-w-[16em] text-3xl font-bold leading-[1.08] sm:text-[2.5rem]" style={{ color: S.text }}>
            {t("landing.comparison.title")}
          </h2>
          <div className="mt-10">
            <ComparisonTable />
          </div>
          <p className="mt-4 max-w-[var(--measure)] text-xs leading-relaxed" style={{ color: S.muted }}>
            {t("landing.comparison.note")}
          </p>
          {/* Internal link into the /vs page — it targets English search intent,
              so the label stays English rather than going through the dicts. */}
          {locale === "en" && (
            <Link
              href="/vs/turbolearn"
              className="relative tap mt-3 inline-block text-sm font-medium underline underline-offset-4"
              style={{ color: S.text }}
            >
              Read the longer Stydra vs TurboLearn AI comparison
            </Link>
          )}
        </section>

        {/* The method, in place of a testimonial wall. Stydra has no real
            users to quote yet, and invented quotes are both a legal risk and
            the first thing a sceptical student spots. */}
        <section aria-label={t("growth.proof.eyebrow")} className="rise mx-auto max-w-6xl px-6 py-20 sm:py-24">
          <div className="grid gap-10 lg:grid-cols-12 lg:gap-12">
            <SectionHead title={t("growth.proof.title")}>
              <p className="mt-5 max-w-[28em] text-base leading-relaxed" style={{ color: S.prose }}>
                {t("growth.proof.attribution")}
              </p>
              <p className="mt-2 max-w-[28em] text-sm leading-relaxed" style={{ color: S.muted }}>
                {t("growth.proof.attributionSub")}
              </p>
            </SectionHead>
            <div className="lg:col-span-8">
              <p className="font-display max-w-[var(--measure)] text-xl leading-snug sm:text-2xl" style={{ color: S.text }}>
                {t("growth.proof.statement")}
              </p>
              <div className="mt-10 grid gap-8 sm:grid-cols-3">
                <ProofColumn title={t("growth.proof.c1Title")} body={t("growth.proof.c1Body")} />
                <ProofColumn title={t("growth.proof.c2Title")} body={t("growth.proof.c2Body")} />
                <ProofColumn title={t("growth.proof.c3Title")} body={t("growth.proof.c3Body")} />
              </div>
              <p className="mt-10 max-w-[var(--measure)] text-sm leading-relaxed" style={{ color: S.muted }}>
                {t("growth.proof.honest")}{" "}
                <Link href="/try" className="font-medium underline underline-offset-4" style={{ color: S.text }}>
                  {t("growth.proof.honestCta")}
                </Link>
              </p>
            </div>
          </div>
        </section>

        <section
          id="pricing"
          aria-label={t("landing.pricing.eyebrow")}
          className="rise mx-auto max-w-6xl scroll-mt-20 px-6 py-20 sm:py-24"
        >
          <h2 className="font-display max-w-[16em] text-3xl font-bold leading-[1.08] sm:text-[2.5rem]" style={{ color: S.text }}>
            {t("landing.pricing.title")}
          </h2>
          <div className="mt-10 grid items-start gap-6 lg:grid-cols-3 lg:gap-8">
            {plans.map((p) => (
              <div
                key={p.name}
                className={p.highlight ? "panel p-6 sm:p-7" : "p-6 sm:p-7"}
                style={p.highlight ? { borderColor: TINT_BORDER } : { borderTop: LINE }}
              >
                <div className="flex items-baseline justify-between gap-3">
                  <h3 className="text-lg font-semibold" style={{ color: S.text }}>
                    {p.name}
                  </h3>
                  {p.highlight && (
                    <span className="label" style={{ color: S.primary }}>
                      {t("landing.pricing.mostPopular")}
                    </span>
                  )}
                </div>
                <p className="mt-4 flex items-baseline gap-1.5">
                  <span className="font-display tnum text-4xl font-bold" style={{ color: S.text }}>
                    {p.price}
                  </span>
                  <span className="text-sm" style={{ color: S.muted }}>
                    {p.period}
                  </span>
                </p>
                {/* A link, not a second button: the card's one button is the
                    month it quotes, and this line is the door to the year —
                    the button names `billing=monthly`, so without this the
                    year would be offered here and opened nowhere. Only Pro has
                    the line (`yearly` is null elsewhere, and with no yearly
                    checkout). In the body colour so the launch note under it
                    keeps the accent to itself; `tap tap-tall` makes it 44px
                    for a thumb without moving anything on the card. */}
                {p.yearly && (
                  <Link href={signupPath("/upgrade?plan=pro&billing=yearly")} className="tnum relative tap tap-tall mt-1.5 block w-fit text-sm underline underline-offset-4" style={{ color: S.prose }}>
                    {t("common.orYearly", { price: p.yearly.price, percent: p.yearly.percent })}
                  </Link>
                )}
                {p.note && (
                  <p className="tnum mt-1.5 text-xs font-medium" style={{ color: S.primary }}>
                    {p.note}
                  </p>
                )}
                <p className="mt-3 text-sm leading-relaxed sm:min-h-[4.5rem]" style={{ color: S.prose }}>
                  {p.desc}
                </p>
                {/* `min-h-11` is the 44px floor, and these three were the
                    only controls on this page below it — measured at 375px
                    they came out 39px tall, while every link in the footer
                    below already carries `min-h-11 min-w-11`. The page knew
                    the rule and the buy buttons were the exception to it. */}
                <Link
                  href={p.href}
                  className={`${p.highlight ? "btn-glow" : "btn-ghost"} mt-6 flex min-h-11 items-center justify-center px-4 py-2.5 text-sm`}
                >
                  {p.cta}
                </Link>
                <ul className="mt-6 space-y-2.5 text-sm" style={{ color: S.text }}>
                  {p.features.map((f) => (
                    <li key={f} className="flex gap-2.5">
                      <Icon name="check" aria-hidden size={15} weight={2.25} color="var(--primary)" className="mt-0.5 shrink-0" />
                      {f}
                    </li>
                  ))}
                </ul>
              </div>
            ))}
          </div>
          {/* The cards sell "Unlimited"; this is the line that says what bounds
              it, linked to the paragraph in /terms that does. Same line, same
              key, same 44px row as /upgrade's —
              tests/unlimited-discloses-fair-use.test.ts. */}
          <p className="mt-4">
            <Link
              href="/terms#fair-use"
              prefetch={false}
              className="inline-flex min-h-11 items-center text-xs underline underline-offset-4"
              style={{ color: S.muted }}
            >
              {t("upgrade.fairUseNote")}
            </Link>
          </p>
          <p className="mt-10 flex max-w-[var(--measure)] items-start gap-2.5 text-sm leading-relaxed" style={{ color: S.muted }}>
            <Icon name="shield" aria-hidden size={16} className="mt-0.5 shrink-0" color="var(--primary)" />
            <span>
              <span className="font-semibold" style={{ color: S.text }}>
                {t("landing.pricing.riskTitle")}
              </span>{" "}
              {t("landing.pricing.riskBody")}{" "}
              {/* "Email us within 7 days" named a channel this page did not
                  supply: no address, no `mailto:`, nothing. /upgrade prints it
                  right here and a signed-out reader cannot reach /upgrade
                  without first making an account, so the one line a buyer acts
                  on before paying was unactionable at the moment of the
                  decision. */}
              <SupportContact t={t} />
            </span>
          </p>
        </section>

        <section
          id="faq"
          aria-label={t("landing.faq.eyebrow")}
          className="rise mx-auto max-w-6xl scroll-mt-20 px-6 py-20 sm:py-24"
        >
          <div className="grid gap-10 lg:grid-cols-12 lg:gap-12">
            <SectionHead title={t("landing.faq.title")}>
              <p className="mt-4 max-w-[24em] text-sm leading-relaxed" style={{ color: S.muted }}>
                {t("landing.faq.askPrefix")}{" "}
                <Link href="/feedback" prefetch={false} className="font-medium underline underline-offset-4" style={{ color: S.text }}>
                  {t("landing.faq.askLink")}
                </Link>{" "}
                {t("landing.faq.askSuffix")}
              </p>
            </SectionHead>
            <dl className="rows lg:col-span-8" style={{ borderTop: LINE, borderBottom: LINE }}>
              {faqs.map((f) => (
                <div key={f.q} className="grid gap-2 py-6 sm:grid-cols-[minmax(0,2fr)_minmax(0,3fr)] sm:gap-8">
                  <dt className="text-base font-semibold" style={{ color: S.text }}>
                    {f.q}
                  </dt>
                  <dd className="text-[15px] leading-relaxed" style={{ color: S.prose }}>
                    {f.a}
                  </dd>
                </div>
              ))}
            </dl>
          </div>
        </section>

        <section className="rise mx-auto max-w-6xl px-6 py-24 sm:py-32" style={{ borderTop: LINE }}>
          <div className="max-w-3xl">
            <h2
              className="font-display text-4xl font-bold leading-[1.04] sm:text-5xl lg:text-[3.5rem]"
              style={{ color: S.text }}
            >
              {t("landing.finalCta.titleLine1")}
              <br />
              <span style={{ color: S.primary }}>{t("landing.finalCta.titleHighlight")}</span>
            </h2>
            <p className="mt-5 max-w-[var(--measure)] text-lg leading-relaxed" style={{ color: S.prose }}>
              {t("landing.finalCta.subtitle")}
            </p>
            <div className="mt-8 flex flex-col gap-3 sm:flex-row">
              <Link
                href="/try"
                className="btn-glow inline-flex items-center justify-center gap-2 px-5 py-3 text-base"
              >
                {t("landing.hero.ctaSecondary")}
                <Icon name="arrowRight" aria-hidden size={16} weight={2.25} />
              </Link>
              <Link
                href={signupPath()}
                className="btn-ghost inline-flex items-center justify-center px-5 py-3 text-base"
              >
                {t("landing.finalCta.button")}
              </Link>
            </div>
          </div>
        </section>
      </main>

      <footer className="mx-auto max-w-6xl px-6 pb-10 pt-14" style={{ borderTop: LINE }}>
        <div className="grid gap-10 md:grid-cols-12">
          <div className="md:col-span-4">
            <div className="flex items-center gap-2">
              <NavLogo size={26} />
              <span className="font-display text-lg font-bold" style={{ color: S.text }}>
                Stydra
              </span>
            </div>
            <p className="mt-3 max-w-[25em] text-sm leading-relaxed" style={{ color: S.muted }}>
              {t("landing.footer.tagline")}
            </p>
          </div>
          {/* min-h-11 on every link in these lists, and no gap between the
              rows to pay for it.

              A bare inline <a> at text-sm is a 17px-tall box. That is under
              the 24x24 CSS pixels WCAG 2.2 asks of a pointer target (2.5.8,
              and the inline-in-a-sentence exception does not cover a link
              that is a row of its own in a nav list), and on a phone it is a
              row you hit by aiming. 44px is the AAA size (2.5.5) and what
              both phone platforms ask for; min-h-11 is how the rest of the
              app spells it. The rows have to be 44px apart as well as 44px
              tall — a target that overlaps its neighbour is aimed at just as
              carefully as a small one — so the list's own gap goes to zero
              and the padding is the whole rhythm.

              Three columns rather than two: at ten rows the product list ran
              longer than the brand block beside it, which left the left half
              of the footer empty on a wide screen. The guides were already a
              group of their own. */}
          <div
            className={`md:col-span-8 grid gap-10 ${locale === "en" ? "sm:grid-cols-3" : "sm:grid-cols-2"}`}
          >
          <nav aria-label={t("landing.footer.product")}>
            <p className="label">{t("landing.footer.product")}</p>
            <ul className="mt-3 text-sm" style={{ color: S.prose }}>
              <li>
                <Link href="/try" className="inline-flex min-h-11 min-w-11 items-center hover:underline">
                  {t("landing.nav.tryFree")}
                </Link>
              </li>
              <li>
                <a href="#how" className="inline-flex min-h-11 min-w-11 items-center hover:underline">
                  {t("landing.nav.howItWorks")}
                </a>
              </li>
              <li>
                <a href="#toolkit" className="inline-flex min-h-11 min-w-11 items-center hover:underline">
                  {t("landing.nav.toolkit")}
                </a>
              </li>
              <li>
                <a href="#pricing" className="inline-flex min-h-11 min-w-11 items-center hover:underline">
                  {t("landing.nav.pricing")}
                </a>
              </li>
              <li>
                <a href="#faq" className="inline-flex min-h-11 min-w-11 items-center hover:underline">
                  {t("landing.nav.faq")}
                </a>
              </li>
              <li>
                <Link href="/feedback" prefetch={false} className="inline-flex min-h-11 min-w-11 items-center hover:underline">
                  {t("landing.footer.feedback")}
                </Link>
              </li>
            </ul>
          </nav>
          {/* Guides target English search intent, so — like the /vs link
              above — they stay English rather than going through the
              dictionaries, heading included. Linking them from the homepage
              is also how a crawler discovers them without relying on the
              sitemap, so all nine search and comparison pages are here, one
              line each: this block is an exemption from the translation rule,
              and tests/landing-i18n.test.ts caps how much of the page it may
              cover. */}
          {locale === "en" && (
            <nav aria-label="Guides">
              <p className="label">Guides</p>
              <ul className="mt-3 text-sm" style={{ color: S.prose }}>
                <li><Link href="/free-flashcard-maker" className="inline-flex min-h-11 min-w-11 items-center hover:underline">Free flashcard maker</Link></li>
                <li><Link href="/pdf-to-flashcards" className="inline-flex min-h-11 min-w-11 items-center hover:underline">PDF to flashcards</Link></li>
                <li><Link href="/youtube-to-notes" className="inline-flex min-h-11 min-w-11 items-center hover:underline">YouTube to notes</Link></li>
                <li><Link href="/powerpoint-to-flashcards" className="inline-flex min-h-11 min-w-11 items-center hover:underline">PowerPoint to flashcards</Link></li>
                <li><Link href="/handwritten-notes-to-flashcards" className="inline-flex min-h-11 min-w-11 items-center hover:underline">Handwritten notes to flashcards</Link></li>
                <li><Link href="/vs/turbolearn" className="inline-flex min-h-11 min-w-11 items-center hover:underline">Stydra vs TurboLearn</Link></li>
                <li><Link href="/vs/anki" className="inline-flex min-h-11 min-w-11 items-center hover:underline">Stydra vs Anki</Link></li>
                <li><Link href="/vs/solvely" className="inline-flex min-h-11 min-w-11 items-center hover:underline">Stydra vs Solvely</Link></li>
                <li><Link href="/vs/quizlet" className="inline-flex min-h-11 min-w-11 items-center hover:underline">Stydra vs Quizlet</Link></li>
              </ul>
            </nav>
          )}
          <nav aria-label={t("landing.footer.accountLegal")}>
            <p className="label">{t("landing.footer.accountLegal")}</p>
            <ul className="mt-3 text-sm" style={{ color: S.prose }}>
              <li>
                <Link href={loginPath()} className="inline-flex min-h-11 min-w-11 items-center hover:underline">
                  {t("landing.nav.login")}
                </Link>
              </li>
              <li>
                <Link href={signupPath()} className="inline-flex min-h-11 min-w-11 items-center hover:underline">
                  {t("landing.nav.getStarted")}
                </Link>
              </li>
              {/* Privacy, Terms, Feedback and the privacy switch, from
                  components/PublicFooter.tsx — the same four rows the nine
                  translated landing pages now render, so neither page can gain
                  or lose one without the other.

                  Feedback is in that set, which means it appears twice in this
                  footer: once in Product, between FAQ and the guides, and once
                  here. That is deliberate. A buyer looking for "how do I reach
                  a human about money" reads the legal column, and it used to
                  answer with two documents and a privacy switch. */}
              <LegalLinks t={t} />
            </ul>
          </nav>
          </div>
        </div>
        {/* The nine translated landings, linked from the page that holds the
            link equity — the language selector's options are buttons that
            exist only while it is open, so without this row the served HTML
            of `/` named none of their URLs. A row under the columns rather
            than a fourth column: nine short names wrap, a column of them
            would be the longest in the footer. Every locale gets it, and
            `current="en"` because `/` is English's landing whatever the
            reader chose, so the server and client render the same hrefs. */}
        <LocaleLinks current="en" label={t("nav.language")} className="mt-10" />
        {/* Who made it, on its own row rather than as a third item in the bar
            below.

            The bar under this is a two-item justify-between row: copyright
            hard left, "Built for students…" hard right. A third string in it
            either collapses the gap that makes those two read as a pair, or
            stacks into a three-line column on a phone that looks like a list
            of equal facts. This is not one of three equal facts — the other
            two are boilerplate, and this is the only sentence on the page
            that says a person is behind it.

            Every word of it is already public in Terms §20: operated by an
            individual rather than a company, based in Seoul, and email is the
            only contact channel and reaches that person directly. Saying it
            on the landing page rather than four clicks deep is the whole
            change. It stops short of a name on purpose — no public document
            on this site carries one, and putting the owner's legal name on
            the front page is their call to make, not a copy decision to make
            on their behalf.

            It sits next to the Feedback link it refers to, which is two rows
            up in the Product column. */}
        <p className="mt-12 max-w-[42em] text-xs leading-relaxed" style={{ color: S.muted }}>
          {t("landing.footer.maker")}
        </p>
        <div
          className="mt-3 flex flex-col gap-2 text-xs sm:flex-row sm:items-center sm:justify-between"
          style={{ color: S.muted }}
        >
          <p>{t("landing.footer.copyright")}</p>
          <p>{t("landing.footer.builtFor")}</p>
        </div>
      </footer>
    </div>
  );
}
