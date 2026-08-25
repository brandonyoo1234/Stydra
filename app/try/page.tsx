"use client";

/**
 * PUBLIC no-signup demo. The whole point: a stranger sees real flashcards built
 * from their own notes BEFORE hitting an account wall. Every landing CTA used
 * to go straight to /auth, which asked for trust the product hadn't earned yet.
 *
 * Generation goes through /api/try (Haiku, 6 cards, IP + global daily caps).
 * The result is stashed via lib/pending-pack so /claim can save it to the
 * account the visitor creates on the way out.
 *
 * That stranger is the common case, not the only one. Four public pages link
 * here — /free-flashcard-maker, /pdf-to-flashcards and /youtube-to-notes
 * through components/UseCasePage.tsx, plus /vs/turbolearn — and a student who
 * already has an account finds those in search like anyone else. So this page
 * asks who is looking before it says anything about accounts. It used to ask
 * nobody, and the sentence it offered them ("create a free account and this
 * pack lands in your library") was one it could not keep: the stash has no
 * name on it, so lib/pending-pack refuses to hand a pack to an account that
 * existed before it was written, and /claim answers that refusal by replacing
 * to /upload. A student who watched six cards appear and pressed the button
 * that promised to save them landed on an empty upload form, with no message
 * and the pack gone.
 *
 * The same sentence had a second way to be false, and it did not need an
 * account at all. The stash is one `localStorage.setItem`, and this page's
 * visitors arrive through a link in a TikTok profile — an in-app webview,
 * where storage is partitioned, ephemeral, or refused. `savePendingPack` used
 * to swallow that and return nothing, so the promise was printed either way and
 * the visitor walked the same road to the same empty form. It reports now, and
 * when it reports false this page stops promising and hands them the cards
 * instead.
 */

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState, useRef, useEffect } from "react";
import { supabase } from "@/lib/supabase";
import { useFunnelOnce } from "@/lib/use-funnel";
import { track } from "@/lib/pixel-boot";
import { S } from "@/lib/theme-tokens";
import { loginPath, signupPath } from "@/lib/auth-intent";
import { NavLogo } from "@/components/NavLogo";
import LanguageSelector from "@/components/LanguageSelector";
import { useI18n } from "@/app/language-provider";
import { savePendingPack, clearPendingPack } from "@/lib/pending-pack";
import { createJsonObjectStream } from "@/lib/jsonl-stream";
import { coerceCard, coerceTitle, flashcardsAsText, type Flashcard } from "@/lib/pack-shape";
import { copyText, reportCopy, type CopyState } from "@/lib/clipboard";
import { BrowserHint } from "@/components/BrowserHint";
import { readApi, apiErrorMessage } from "@/lib/api-response";
import {
  fetchWithDeadline,
  readWithStallDeadline,
  AI_REQUEST_DEADLINE_MS,
} from "@/lib/fetch-deadline";
import { useLeaveSignal } from "@/lib/leave-signal";
import { UserFacingError, userMessage } from "@/lib/user-error";
import { useSingleFlight } from "@/lib/single-flight";
import {
  demoNotesHint,
  demoCharsToGo,
  demoTooShort,
  noticeSurvivingEdit,
  type DemoNotice,
} from "@/lib/demo-limits";
import { scrollBehavior } from "@/lib/reduced-motion";

type GenItem = { t: "title"; title: string } | { t: "card"; question: string; answer: string };

const SAMPLE = `Photosynthesis converts light energy into chemical energy stored in glucose. It happens in two linked stages inside the chloroplast.

The light-dependent reactions occur in the thylakoid membranes. Chlorophyll absorbs photons, which excite electrons and drive them along the electron transport chain. Water is split (photolysis), releasing oxygen as a by-product and replacing the lost electrons. The energy carried by those electrons pumps protons into the thylakoid space, creating a gradient. As protons flow back out through ATP synthase, ATP is made — this is chemiosmosis. NADP+ is reduced to NADPH.

The Calvin cycle takes place in the stroma and does not need light directly. The enzyme RuBisCO fixes carbon dioxide onto a five-carbon sugar, RuBP. The resulting molecules are reduced using the ATP and NADPH from the light reactions to form G3P, some of which becomes glucose while the rest regenerates RuBP so the cycle can continue.

Three factors can each become the limiting factor: light intensity, carbon dioxide concentration, and temperature. Whichever is in shortest supply caps the overall rate — increasing the others will not help until the limiting factor is addressed.`;

/**
 * Where the account offer goes when this page already knows the browser won't
 * carry the pack.
 *
 * `growth.try.carryBlocked` says it in as many words — "copy your cards first
 * … create your free account, then paste them straight in" — and the button
 * under that sentence went to a bare /auth. A bare /auth lands a new account
 * on /onboarding and then the dashboard (lib/safe-path.ts): no textarea, and
 * nothing on screen about the cards now sitting on their clipboard, which the
 * page told them to put there thirty seconds earlier.
 *
 * `/upload?carry=lost` is the screen that finishes the sentence. It is already
 * written and already reached — /claim sends the visitor whose stash turned out
 * to be empty there, and `upload.carryLost` reads "Paste your notes, or the
 * cards you copied, and it rebuilds in a few seconds". That sentence was
 * written for exactly this visitor. They were the only ones who couldn't get
 * to it: /claim discovers the failure after the account, and this page knows
 * before it.
 *
 * `signupPath` encodes it whole, so /upload's own `?carry=` survives being
 * carried as one parameter of /auth's — through `safeInternalPath`, then
 * `signupDestination`'s `?next=`, then onboarding's replace.
 * tests/claim-empty-handed.test.ts holds that chain.
 *
 * It also marks the link as signup, which is why the three buttons that make
 * an account use it and the nav's "log in" doesn't: /auth reads the mark to
 * pick its heading and which of its two buttons Enter presses.
 */
const CARRY_LOST_SIGNUP = signupPath("/upload?carry=lost");

function DemoCard({ card, index }: { card: Flashcard; index: number }) {
  const { t } = useI18n();
  const [flipped, setFlipped] = useState(false);
  return (
    <button
      onClick={() => setFlipped((f) => !f)}
      aria-expanded={flipped}
      className="w-full text-left rounded-2xl p-5 transition"
      style={{
        background: S.surface,
        border: `1px solid ${flipped ? S.primary : S.border}`,
        animation: "splashRise 420ms cubic-bezier(0.16, 1, 0.3, 1) both",
        animationDelay: `${Math.min(index * 70, 500)}ms`,
      }}
    >
      <div className="flex items-start justify-between gap-4">
        <p className="text-sm font-medium leading-relaxed" style={{ color: S.text }}>
          {card.question}
        </p>
        <span
          className="shrink-0 rounded-full px-2 py-0.5 text-[10px] font-medium uppercase tracking-wider"
          style={{
            background: "color-mix(in srgb, var(--primary) 12%, var(--bg))",
            color: S.primary,
          }}
        >
          {index + 1}
        </span>
      </div>
      {flipped ? (
        <p className="mt-3 text-sm leading-relaxed" style={{ color: S.accent }}>
          {card.answer}
        </p>
      ) : (
        <p className="mt-3 text-xs" style={{ color: S.muted }}>
          {t("growth.try.tapToReveal")}
        </p>
      )}
    </button>
  );
}

export default function TryPage() {
  const leaveSignal = useLeaveSignal();
  const router = useRouter();
  const { locale, t } = useI18n();
  /**
   * The id of the account looking at this page, `null` for a stranger.
   *
   * `getSession`, not `getUser`: this reads what the browser already holds
   * rather than asking the network, and a public demo must not wait on a round
   * trip to draw itself. A read that fails, or one still in flight, leaves this
   * null — a stranger, which is what this page assumed before it asked at all,
   * so the worst an unanswered question can do is give back today's behaviour.
   */
  const [accountId, setAccountId] = useState<string | null>(null);
  const [notes, setNotes] = useState("");
  const [streaming, setStreaming] = useState(false);
  /**
   * The sentence the last press left on screen, and what it is a verdict on.
   *
   * It used to be the sentence alone, and one of the two things it can say is a
   * count taken of the textarea — "add 50 more characters" — which stops being
   * true the moment the next character is typed. Nothing here dropped it: the
   * two controls that replace the notes wholesale both cleared it, and typing,
   * the way a visitor actually answers it, did not. So the alert kept quoting a
   * number from a string that no longer existed, next to a live hint quoting the
   * real one and a button that had already started accepting the press.
   *
   * See `noticeSurvivingEdit` in lib/demo-limits.ts for which half goes.
   */
  const [error, setError] = useState<DemoNotice | null>(null);
  // Whether the failure on screen is one an account would get past. Set from
  // the status rather than from a single code: a 400 is something the visitor
  // can fix by editing what they pasted, and pushing a signup button at
  // someone who was told to write more is noise. Everything else — both daily
  // caps, an outage, a model that wouldn't answer — is ours, and the account
  // is the honest next step, not a consolation.
  const [offerAccount, setOfferAccount] = useState(false);
  const [title, setTitle] = useState("");
  const [cards, setCards] = useState<Flashcard[]>([]);
  const [saving, setSaving] = useState(false);
  // A flag, not a message: the string is looked up at render, so it follows the
  // language selector in the nav the way every other sentence here does.
  const [saveFailed, setSaveFailed] = useState(false);
  /**
   * Whether this browser refused to hold the pack across signup.
   *
   * False until the stash has actually been attempted, which is the honest
   * default and not an optimistic one: the panel this feeds only renders once
   * `hasPack` is true, and the effect that writes the stash runs off the same
   * condition, so there is no frame where the promise is shown before the write
   * that backs it was tried.
   */
  const [carryBlocked, setCarryBlocked] = useState(false);
  const [copied, setCopied] = useState<CopyState>("idle");
  // See lib/clipboard.ts: the report is withdrawn by the press that raised it.
  const copyTimer = useRef<number | null>(null);
  const resultRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    let alive = true;
    supabase.auth
      .getSession()
      .then(({ data }) => {
        if (alive) setAccountId(data.session?.user.id ?? null);
      })
      .catch((e) => {
        // Left as a stranger on purpose — see the note on `accountId`.
        console.error("[try] session lookup failed:", e);
      });
    return () => {
      alive = false;
    };
  }, []);

  // Two events for one arrival, and they are not the same claim. `page_view`
  // is first-party only and exists so the landing→demo rate has a denominator
  // on this side of the click. `view_content` is Meta's, and it is the last
  // thing an ad account hears about a visitor who reads this page and leaves —
  // the step before `lead`, which only a finished pack earns.
  useFunnelOnce("page_view", true, { locale });
  useFunnelOnce("view_content", true, { locale });

  /**
   * A pack worth keeping: cards on screen and nothing still arriving.
   *
   * This used to be a `done` flag set only after a stream that finished
   * cleanly. A connection that drops after six cards leaves six real cards the
   * visitor watched appear one by one — and under `done` that visitor got an
   * error, no signup panel anywhere on the page, and nothing written for
   * /claim to find. The demo had worked, and the product both told them it
   * hadn't and forgot what it made. Whether the last byte arrived is our
   * problem; six cards is six cards.
   */
  const hasPack = !streaming && cards.length > 0;

  // Kept available to /claim even if they wander off and come back through
  // login rather than the button.
  //
  // The fallback title is `upload.untitledPack` rather than one of this page's
  // own strings: a claimed demo pack lands in the same table, and shows up in
  // the same library list, as everything /upload makes. One name for one thing.
  // It only shows if the title line itself was malformed — the stream sends it
  // before any card — but a blank row in a brand-new account is a bad first
  // impression to leave to chance.
  //
  // Only for a stranger. The stash is the handoff across signup and nothing
  // else, so writing one for somebody who is already signed in stores a pack
  // its own author can never claim — and leaves it sitting in this browser for
  // a week, where the next person to make an account on this machine is
  // offered it as theirs. That is the exact hazard `accountCreated` exists to
  // prevent, and it does prevent it, right up until we write a pack that
  // predates nobody.
  //
  // And the answer is read rather than dropped. This is the only thing on the
  // page that knows whether the sentence under the cards — "create a free
  // account and this pack lands in your library" — is one we can keep.
  useEffect(() => {
    if (hasPack && !accountId) {
      // eslint-disable-next-line react-hooks/set-state-in-effect -- the write to localStorage is the external system, and its refusal is only knowable from here
      setCarryBlocked(
        !savePendingPack({ title: title || t("upload.untitledPack"), flashcards: cards }),
      );
    }
  }, [hasPack, title, cards, t, accountId]);

  /**
   * The one way out when the browser won't carry the pack: put it where the
   * visitor's own software can.
   *
   * Copy rather than download, for the same reason /notes copies a transcript:
   * this is a phone, and a .txt in the downloads folder is harder to find again
   * than the notes app they are about to paste into. `copyText` reports whether
   * it worked — a demo that has already failed to keep their cards once does
   * not get to say "Copied!" on faith.
   */
  async function copyCards() {
    const text = flashcardsAsText(title || t("upload.untitledPack"), cards);
    reportCopy(copyTimer, setCopied, (await copyText(text)) ? "ok" : "failed");
  }

  // One at a time — see lib/single-flight.ts. This one is uncapped per
  // visitor beyond the daily limit, so a double-tap spends two of the demo's
  // shared daily budget on one stranger.
  const generate = useSingleFlight(runGenerate);

  /**
   * The signed-in half of "keep this pack": save it here, now, to the account
   * already in this browser.
   *
   * Not the signup route with the account step skipped — that route can't work
   * for this person. It writes the pack to a key with nobody's name on it and
   * asks /claim to hand it over, and /claim asks lib/pending-pack, which
   * refuses any pack older than the account claiming it. This is the same
   * insert /claim would do, minus the browser storage nobody can prove
   * ownership of.
   *
   * Single-flight for the same reason generating is: a second tap on a phone
   * would put the same six cards in the library twice.
   */
  const save = useSingleFlight(runSave);

  async function runSave() {
    if (!accountId) return;
    setSaveFailed(false);
    setSaving(true);
    try {
      const { data, error: insertError } = await supabase
        .from("packs")
        .insert({
          user_id: accountId,
          title: title || t("upload.untitledPack"),
          // The demo writes flashcards and nothing else; the guide and the
          // concepts fill in when they build a pack from the app. Same shape
          // /claim inserts, so a claimed pack and a saved one are one thing.
          study_guide: [],
          key_concepts: [],
          flashcards: cards,
        })
        // The id is all this page does with the row — asking for the rest
        // sends the cards it just uploaded straight back down, usually to a
        // phone.
        .select("id")
        .single();

      if (insertError || !data) {
        // Not insertError.message: PostgREST answers in English whatever the
        // student's language, and names our columns and policies while it does
        // it. The pack is still on screen and the button is still live.
        console.error("[try] save failed:", insertError);
        setSaveFailed(true);
        return;
      }
      router.push(`/pack/${data.id}`);
    } catch (e) {
      // A dropped connection rejects rather than returning an error. Without
      // this the button would stay disabled with nothing said.
      console.error("[try] save threw:", e);
      setSaveFailed(true);
    } finally {
      setSaving(false);
    }
  }

  async function runGenerate() {
    if (demoTooShort(notes)) {
      // The number, not "a bit more". `growth.try.tooShort` still exists and is
      // still what /api/try's demo_too_short translates to — that path is for a
      // caller who didn't come through this page, and has no count to quote.
      setError({
        text: t("growth.try.needMore", { count: demoCharsToGo(notes) }),
        // A count of what is in the box right now, and true of nothing else.
        aboutNotes: true,
      });
      // Clears too: this branch returns before the reset below, so a visitor
      // who hit an outage and then trimmed their notes would keep the signup
      // button underneath a message telling them to write more.
      setOfferAccount(false);
      return;
    }
    setError(null);
    setOfferAccount(false);
    // Clears too, for the same reason as the branch above: this one is about a
    // save, and the save was of the pack now being replaced. `setCards([])`
    // below takes the panel and this line off screen while the new pack
    // streams, so it survives out of sight and is back the moment the panel is
    // — a red alert telling a visitor we couldn't save a pack that has never
    // been saved and was never asked to be.
    setSaveFailed(false);
    setCards([]);
    setTitle("");
    // The pack that was on screen is being replaced, so it stops being what
    // /claim should save. A run that succeeds overwrites the stash anyway; this
    // is for the run that doesn't. Without it, a second attempt that hits the
    // daily cap or an outage shows a signup panel offering to keep "your pack"
    // while the only pack in storage is the one they just discarded — they
    // create an account and are handed the wrong material.
    clearPendingPack();
    setStreaming(true);

    /**
     * Whether an account gets them past whatever went wrong.
     *
     * Starts true because almost everything below is ours: both daily caps, an
     * outage, a model that wouldn't answer, a stream that stopped mid-flight.
     * The one exception — a 400 about what they pasted — says so, and pushing a
     * signup button at someone who was just told to write more is noise.
     */
    let ours = true;

    // Accumulate in locals — state is async and would go stale in the read loop.
    const acc = { title: "", cards: [] as Flashcard[] };
    // Coerced, not cast — see lib/pack-shape.ts. This is the first screen a
    // visitor ever sees, so a malformed line has to cost them one card, not
    // the demo.
    const handleItem = (parsed: unknown) => {
      const obj = parsed as GenItem;
      if (!obj || typeof obj !== "object") return;
      if (obj.t === "title") {
        const title = coerceTitle(obj.title, "");
        if (!title) return;
        acc.title = title;
        setTitle(title);
      } else if (obj.t === "card") {
        const card = coerceCard(obj);
        if (!card) return;
        acc.cards.push(card);
        setCards([...acc.cards]);
      }
    };

    try {
      const res = await fetchWithDeadline("/api/try", {
        method: "POST",
        signal: leaveSignal(),
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ notes, language: locale }),
      }, { ms: AI_REQUEST_DEADLINE_MS, message: t("common.timedOut") });

      if (!res.ok) {
        // Only on the failure branch: readApi reads the whole body, and on a
        // success that body is the stream this page exists to render.
        const failure = await readApi(res);
        if (!failure.ok) {
          ours = failure.status !== 400;
          // First-party only, and tagged with the code rather than the
          // sentence: `demo_ip_used`, `demo_day_global` and `demo_unavailable`
          // are three different things to be told, and telling them apart is
          // the whole point of the row — one is a cap working, one is a cap
          // that ran out for everybody, and one is an outage. A shared address
          // behind carrier-grade NAT shows up here as `demo_ip_used` at a rate
          // no honest visitor produces, which is the reading the runbook wants
          // before any money is spent on traffic that lands here.
          //
          // Nothing about this event goes to Meta. A refusal is not an
          // interest signal, and the fair-use codes in particular
          // (`rate_burst`, `rate_month`) are refusals this product
          // deliberately never sells an upgrade against.
          track("demo_refused", { locale, refusalCode: failure.code ?? undefined });
          throw new UserFacingError(apiErrorMessage(failure, t, "growth.try.failed"));
        }
        throw new Error(`${res.status} with a body that read as success`);
      }
      if (!res.body) throw new Error("200 with no body to read");

      const reader = res.body.getReader();
      const decoder = new TextDecoder();
      const items = createJsonObjectStream(handleItem);
      for (;;) {
        const { done: streamDone, value } = await readWithStallDeadline(
          reader,
          undefined,
          t("common.timedOut"),
        );
        if (streamDone) break;
        items.push(decoder.decode(value, { stream: true }));
      }
      // Final decode with stream:false flushes any trailing partial multi-byte
      // character — a card ending mid-emoji or mid-accent would otherwise be
      // corrupted into U+FFFD.
      items.push(decoder.decode());
      items.flush();

      // A stream that arrived and carried no usable card is our failure, not
      // theirs — same as any 5xx, and it gets the same way forward.
      if (acc.cards.length === 0) throw new Error("stream carried no usable card");
      // The optimisation event, and the one moment it is true: a stranger
      // pasted their own notes and has a finished pack on the screen. It fires
      // here rather than around the fetch above because `readApi` consumes the
      // failure body and this stream parser owns the success one — there is no
      // wrapper that could hold both. Once per completed pack: the demo is
      // capped at one per address, and the button is disabled while it runs.
      track("lead", { locale, userId: accountId ?? undefined });
      requestAnimationFrame(() =>
        resultRef.current?.scrollIntoView({ behavior: scrollBehavior(), block: "start" }),
      );
    } catch (err) {
      // The only record of a dropped stream: the visitor sees a sentence they
      // can act on, and nothing else here reaches a log.
      console.error("[try] generation failed:", err);
      // Only a message we wrote reaches the screen. A dropped stream rejects
      // `reader.read()` with a native TypeError, and putting its text up left a
      // stranger reading the browser's own untranslated "network error" as the
      // last thing this product ever said to them.
      // `ours` answers both questions at once, and it is the same answer to
      // both: the one failure an account does not get the visitor past is the
      // 400 about what they pasted, and that is also the only one an edit to
      // what they pasted can make untrue. A cap, an outage or a dropped stream
      // is neither — it survives the typing, and so does the signup button
      // drawn inside the same alert.
      setError({ text: userMessage(err, t("growth.try.failed")), aboutNotes: !ours });
      setOfferAccount(ours);
    } finally {
      // In a finally: a throw from inside the catch — `userMessage`, the
      // dictionary lookup — skipped this, and the demo's one button is
      // disabled while `streaming` is true. This page is a stranger's first
      // and possibly only look at the product.
      setStreaming(false);
    }
  }

  const hasResult = cards.length > 0 || streaming;

  /**
   * What the textarea has to say for itself, said while they type.
   *
   * Both of this page's rules about length used to be invisible until after the
   * press. Under the minimum, the button took the click and answered "add a bit
   * more material" without ever saying how much more — on the one screen in this
   * product a stranger reaches before they trust it. Over the ceiling, nothing
   * was said at all: the route sliced the paste to its first 6,000 characters
   * and built six cards out of the opening, which looks exactly like a product
   * that ignored your material and nothing like a limit.
   */
  const hint = demoNotesHint(notes);

  return (
    <div className="min-h-screen font-sans" style={{ background: S.bg, color: S.text }}>
      {/* Theme-tinted backdrop, matching the landing hero */}
      <div
        className="pointer-events-none absolute inset-x-0 top-0 h-[420px]"
        aria-hidden
        style={{
          background:
            "radial-gradient(560px 340px at 50% 0%, color-mix(in srgb, var(--primary) 10%, transparent), transparent 70%)",
        }}
      />

      <nav className="relative mx-auto flex max-w-3xl items-center justify-between px-4 sm:px-6 py-5">
        <Link href="/" className="flex items-center gap-2">
          <NavLogo size={38} />
          <span className="text-xl font-semibold tracking-tight font-display">Stydra</span>
        </Link>
        <div className="flex items-center gap-3">
          <LanguageSelector />
          {/* "Log in" is the wrong thing to offer somebody who already is. */}
          <Link
            href={accountId ? "/dashboard" : loginPath()}
            className="rounded-full px-4 py-2 text-sm font-medium transition"
            style={{ border: `1px solid ${S.border}`, color: S.accent }}
          >
            {accountId ? t("growth.try.signedInNav") : t("growth.try.login")}
          </Link>
        </div>
      </nav>

      <main id="main" tabIndex={-1} className="relative mx-auto max-w-3xl px-4 sm:px-6 pb-24">
        <div className="pt-4 sm:pt-8">
          {/* Above the pitch rather than below it, because the visitor it is
              for is one tap from a signup that will lose them — see
              lib/webview.ts. It renders nothing at all in a real browser. */}
          <BrowserHint />
          <p
            className="text-xs font-medium uppercase tracking-[0.2em] mb-3"
            style={{ color: S.primary }}
          >
            {t("growth.try.eyebrow")}
          </p>
          <h1 className="font-display text-3xl sm:text-4xl font-bold tracking-tight">
            {t("growth.try.heading")}
          </h1>
          <p className="mt-3 text-sm sm:text-base leading-relaxed" style={{ color: S.muted }}>
            {t("growth.try.sub")}
          </p>
          {/* Said before the demo runs, not after. This one costs a slot of the
              daily allowance /api/try gives each IP — a shared school or halls
              connection has one allowance between everyone on it — and it builds six
              cards with the fast model when this student's own account builds a
              full pack with the better one. They can still run it; they should
              just know there's a shorter way round. */}
          {accountId && (
            <div
              className="mt-6 flex flex-col sm:flex-row sm:items-center justify-between gap-3 rounded-2xl px-4 py-3"
              style={{ background: S.surface, border: `1px solid ${S.border}` }}
            >
              <p className="text-sm leading-relaxed" style={{ color: S.muted }}>
                {t("growth.try.signedInNotice")}
              </p>
              <Link
                href="/upload"
                className="shrink-0 rounded-full px-5 py-2 text-sm font-semibold no-underline text-center"
                style={{ background: S.primary, color: S.primaryDark }}
              >
                {t("growth.try.signedInNoticeCta")}
              </Link>
            </div>
          )}
        </div>

        <div className="mt-8">
          <div className="flex items-center justify-between mb-2">
            <label
              htmlFor="try-notes"
              className="text-sm font-medium"
              style={{ color: S.accent }}
            >
              {t("growth.try.label")}
            </label>
            <button
              onClick={() => {
                setNotes(SAMPLE);
                setError(null);
                setOfferAccount(false);
              }}
              className="relative tap text-xs font-medium underline transition hover:opacity-70"
              style={{ color: S.muted }}
            >
              {t("growth.try.useSample")}
            </button>
          </div>
          <textarea
            id="try-notes"
            value={notes}
            onChange={(e) => {
              setNotes(e.target.value);
              // The third way the notes are replaced, and the only one a
              // visitor uses. "Use sample notes" and "Try other notes" both
              // cleared what the last press said about the box; typing an
              // answer to that very sentence left it on screen, quoting a count
              // of text that had been gone for several words. Only the verdict
              // on the notes goes — see `noticeSurvivingEdit`.
              setError(noticeSurvivingEdit);
            }}
            rows={9}
            disabled={streaming}
            aria-describedby={hint ? "try-notes-hint" : undefined}
            placeholder={t("growth.try.placeholder")}
            className="w-full rounded-2xl px-4 py-3 text-sm leading-relaxed outline-none transition-colors disabled:opacity-60"
            style={{ background: S.surface, border: `1px solid ${S.border}`, color: S.text }}
          />
          {/* Not a live region: React rerenders this on every keystroke, and a
              polite announcement per character is worse than none. It hangs off
              the textarea instead, so it is read with the field a screen-reader
              user is standing in. The `role="alert"` on the press is unchanged
              and still announces. */}
          {hint && (
            <p id="try-notes-hint" className="mt-2 text-xs" style={{ color: S.muted }}>
              {hint.kind === "short"
                ? t("growth.try.needMore", { count: hint.needed })
                : t("growth.try.willTrim", { limit: hint.limit })}
            </p>
          )}
          <div className="mt-4 flex flex-col sm:flex-row sm:items-center gap-3">
            <button
              onClick={() => void generate()}
              disabled={streaming || notes.trim().length === 0}
              className="btn-glow rounded-full px-7 py-3 text-sm font-semibold disabled:opacity-60 disabled:cursor-not-allowed"
              style={{ background: S.primary, color: S.primaryDark }}
            >
              {streaming ? t("growth.try.building") : t("growth.try.cta")}
            </button>
            <p className="text-xs" style={{ color: S.muted }}>
              {/* The number comes from the cap that enforces it. This line and
                  the 429 that turns a fourth request away are the same claim,
                  and the sentence used to write "3" into all ten dictionaries
                  while the refusal took `{limit}` from the constant. */}
              {t("growth.try.noAccount")}
            </p>
          </div>
        </div>

        {error && (
          <div
            role="alert"
            className="mt-6 rounded-2xl px-4 py-3 text-sm"
            style={{
              background: "color-mix(in srgb, #F87171 10%, var(--bg))",
              border: "1px solid color-mix(in srgb, #F87171 35%, var(--bg))",
              color: "#F87171",
            }}
          >
            <p>{error.text}</p>
            {/*
              Withheld when a pack survived, because the panel under the cards
              is already making this offer with better words and the right
              destination — this one goes to /auth, which doesn't claim the
              pack, and a visitor takes the nearest button.
            */}
            {offerAccount && !hasPack && (
              // Both daily caps say "create a free account to keep going", and
              // to somebody who has one that reads as being told to make a
              // second. Their account is the way past this — it just isn't the
              // signup form.
              <Link
                href={accountId ? "/upload" : signupPath()}
                className="mt-3 inline-flex rounded-full px-5 py-2 text-sm font-semibold"
                style={{ background: S.primary, color: S.primaryDark }}
              >
                {accountId ? t("growth.try.signedInNoticeCta") : t("growth.try.createAccount")}
              </Link>
            )}
          </div>
        )}

        {hasResult && (
          <div ref={resultRef} className="mt-12 scroll-mt-6">
            <div className="flex items-baseline justify-between gap-4 mb-5">
              <h2 className="font-display text-xl sm:text-2xl font-bold tracking-tight">
                {title || t("growth.try.buildingTitle")}
              </h2>
              {streaming && (
                <span className="text-xs shrink-0" style={{ color: S.primary }}>
                  {t("growth.try.writing")}
                </span>
              )}
            </div>

            <div className="space-y-3">
              {cards.map((card, i) => (
                <DemoCard key={i} card={card} index={i} />
              ))}
              {streaming && (
                <div
                  className="skeleton rounded-2xl"
                  style={{ height: 92, border: `1px solid ${S.border}` }}
                />
              )}
            </div>

            {hasPack && (
              <div
                className="mt-8 rounded-2xl p-6 text-center"
                style={{
                  background: "color-mix(in srgb, var(--primary) 8%, var(--bg))",
                  border: `1px solid color-mix(in srgb, var(--primary) 30%, var(--bg))`,
                }}
              >
                <h3 className="font-display text-lg sm:text-xl font-bold tracking-tight">
                  {accountId ? t("growth.try.signedInHeading") : t("growth.try.saveHeading")}
                </h3>
                {/* The promise, or the reason it isn't one. A visitor whose
                    browser refused the stash gets told so here rather than on
                    /claim, which is after the account, after the redirect, and
                    too late to copy anything: the cards are gone by then.
                    role="alert" because this replaces a line that was already
                    on screen — the panel doesn't appear because of it. */}
                {!accountId && carryBlocked ? (
                  <p
                    role="alert"
                    className="mt-2 text-sm leading-relaxed mx-auto max-w-md font-medium"
                    style={{ color: "#F59E0B" }}
                  >
                    {t("growth.try.carryBlocked")}
                  </p>
                ) : (
                  <p
                    className="mt-2 text-sm leading-relaxed mx-auto max-w-md"
                    style={{ color: S.muted }}
                  >
                    {accountId ? t("growth.try.signedInBody") : t("growth.try.saveBody")}
                  </p>
                )}
                {saveFailed && (
                  // role="alert" — nothing here moves focus, and the button
                  // goes straight back to saying "save" once the attempt ends.
                  <p role="alert" className="mt-3 text-sm" style={{ color: "#F87171" }}>
                    {t("growth.try.signedInFailed")}
                  </p>
                )}
                <div className="mt-5 flex flex-col sm:flex-row items-center justify-center gap-3">
                  {accountId ? (
                    <button
                      onClick={() => void save()}
                      disabled={saving}
                      className="btn-glow w-full sm:w-auto rounded-full px-7 py-3 text-sm font-semibold disabled:opacity-60 disabled:cursor-not-allowed"
                      style={{ background: S.primary, color: S.primaryDark }}
                    >
                      {saving ? t("growth.try.signedInSaving") : t("growth.try.signedInCta")}
                    </button>
                  ) : carryBlocked ? (
                    // Not /claim, and not "save my pack": there is nothing for
                    // /claim to find, so sending them there is the same walk to
                    // an empty /upload this whole change exists to stop. The
                    // account is still worth making — it is where the pack they
                    // are copying is going — it just isn't the thing carrying
                    // the pack any more, so the button stops saying it is.
                    //
                    // Which left it going nowhere in particular. It said "then
                    // paste them straight in" and opened a dashboard. It goes
                    // to the paste box now, with the reason attached — see
                    // CARRY_LOST_SIGNUP.
                    <>
                      <button
                        onClick={() => void copyCards()}
                        className="btn-glow w-full sm:w-auto rounded-full px-7 py-3 text-sm font-semibold"
                        style={{ background: S.primary, color: S.primaryDark }}
                      >
                        {copied === "ok"
                          ? t("pack.copied")
                          : copied === "failed"
                            ? t("pack.copyFailed")
                            : t("growth.try.copyCards")}
                      </button>
                      <Link
                        href={CARRY_LOST_SIGNUP}
                        className="btn-ghost w-full sm:w-auto rounded-full px-6 py-3 text-sm font-medium"
                        style={{ border: `1px solid ${S.border}`, color: S.accent }}
                      >
                        {t("growth.try.createAccount")}
                      </Link>
                    </>
                  ) : (
                    <Link
                      href={signupPath("/claim")}
                      className="btn-glow w-full sm:w-auto rounded-full px-7 py-3 text-sm font-semibold"
                      style={{ background: S.primary, color: S.primaryDark }}
                    >
                      {t("growth.try.saveCta")}
                    </Link>
                  )}
                  <button
                    onClick={() => {
                      setCards([]);
                      setTitle("");
                      setNotes("");
                      // The same clears runGenerate does, because this button
                      // is the other way an attempt ends: it empties the
                      // screen and asks for new notes.
                      //
                      // `error` can be set with a pack on screen — a stream
                      // that drops after the third card leaves both — and the
                      // signup button under that alert is deliberately
                      // withheld while a pack survived, so taking the cards
                      // away made a "create a free account to keep going"
                      // offer appear, beneath a red line about the attempt
                      // this press just abandoned. Nothing else clears them:
                      // there is no other press between here and an empty
                      // page.
                      setError(null);
                      setOfferAccount(false);
                      setSaveFailed(false);
                      // "Try again" is the one control on this page that means
                      // "not this one". Leaving it stashed lets the banner on
                      // every other page go on nagging about a pack they
                      // rejected, and hands it to /claim if they sign up
                      // without generating a second one.
                      clearPendingPack();
                      window.scrollTo({ top: 0, behavior: scrollBehavior() });
                    }}
                    className="btn-ghost w-full sm:w-auto rounded-full px-6 py-3 text-sm font-medium"
                    style={{ border: `1px solid ${S.border}`, color: S.accent }}
                  >
                    {t("growth.try.again")}
                  </button>
                </div>
              </div>
            )}
          </div>
        )}

        {hasPack && (
          <p className="mt-8 text-center text-xs leading-relaxed" style={{ color: S.muted }}>
            {t("growth.try.footnote")}
          </p>
        )}
      </main>
    </div>
  );
}
