"use client";

/**
 * The demo, on the page that spent eight hundred words arguing for it.
 *
 * Every use-case page describes what Stydra does and then links away to `/try`
 * to prove it. That link is the whole conversion and it is also the moment the
 * visitor leaves the page they searched for — and the numbers say they mostly
 * do not arrive: twenty-seven paid visitors landed on these pages and made
 * zero packs. A page that does the thing is worth more than a page that
 * describes it, which is the last open item in SEO-PLAN.md.
 *
 * Three things this is NOT, each for a reason worth writing down:
 *
 *  1. **Not `/try` lifted into a component.** `/try` is two thousand lines of
 *     translated copy, campaign carry, the photo path, the sample pack and the
 *     in-app-browser bridge, and every one of those reaches `useI18n`.
 *     `tests/lang-link.test.ts` decides a page "speaks the reader's language"
 *     by finding `useI18n` anywhere in its import tree, so importing one line
 *     of that into `UseCasePage` would silently drop all five use-case pages
 *     out of `FIXED_LANGUAGE_PATHS` — the pages that are English on purpose
 *     would stop declaring it. So this shares the *lib* layer with `/try` and
 *     none of its React: same route, same coercion, same deadlines, same
 *     stream reader, English only.
 *
 *  2. **Not a new abuse surface.** It posts to the same `/api/try`, which
 *     carries its own per-IP hourly, per-IP daily and global daily ceilings and
 *     fails closed. Nothing here can spend a token the demo could not already
 *     spend from `/try`.
 *
 *  3. **Not a file drop or a URL box**, however much the page around it is
 *     about PDFs or lectures. The demo reads pasted text and nothing else, so a
 *     drop zone here would be a control that cannot keep its promise on the one
 *     screen where the visitor finds out — the exact failure the `HERO` table
 *     in UseCasePage.tsx exists to stop. The page's own intent goes in the
 *     *words*: what to paste, and which half of the job still needs the free
 *     account. `copy.note` is where a page says the second part out loud.
 */

import { useRef, useState } from "react";
import Link from "next/link";
import { Icon } from "@/components/Icon";
import { S } from "@/lib/theme-tokens";
import { signupPath } from "@/lib/auth-intent";
import { authHint } from "@/lib/auth-hint";
import { readApi } from "@/lib/api-response";
import { track } from "@/lib/pixel-boot";
import { savePendingPack } from "@/lib/pending-pack";
import { createJsonObjectStream } from "@/lib/jsonl-stream";
import { coerceCard, coerceTitle, type Flashcard } from "@/lib/pack-shape";
import { UserFacingError, userMessage } from "@/lib/user-error";
import { useLeaveSignal } from "@/lib/leave-signal";
import { demoCharsToGo, demoNotesHint, demoTooShort, TRY_MAX_CHARS } from "@/lib/demo-limits";
import { AI_REQUEST_DEADLINE_MS, fetchWithDeadline, readWithStallDeadline } from "@/lib/fetch-deadline";
import { isAiOutageCode, useAiDown } from "@/lib/use-ai-health";
import { AiDownNote } from "@/components/AiDownNote";

/** One line off the JSONL stream `/api/try` answers with. */
type GenItem = { t: "title"; title: string } | { t: "card"; question: string; answer: string };

/**
 * What this page asks for, in its own words.
 *
 * Four strings rather than one, because the page-specific part is not
 * decoration: someone who came holding a PDF needs to be told, before they
 * type, that this box takes text out of it and the free account takes the file
 * itself. A generic "paste your notes" on that page is the apology the closing
 * copy used to have to make.
 */
export type UseCaseDemoCopy = {
  /** The heading over the box. */
  heading: string;
  /** What the page's own visitor should paste. Becomes the field's label. */
  label: string;
  /** How to get it, in the page's own terms. */
  placeholder: string;
  /** What the demo will and will not do here. Says the limit before they hit it. */
  note: string;
};

const LINE = `1px solid ${S.border}`;

/**
 * English, and deliberately so — `/try` says all of this in ten languages, and
 * these five pages target English search strings. See the docblock above.
 */
const TIMED_OUT = "That is taking longer than it should. Check your connection and try again.";
const FAILED = "Something went wrong making those cards. Try again in a moment.";

/**
 * One card, face down.
 *
 * The answer is in the DOM either way in `/try` too — this is a preview, not an
 * exam, and hiding it behind a press is what makes the six cards readable at a
 * glance rather than a wall of text. `aria-expanded` is what says so to a
 * screen reader, since the press changes this button's own contents.
 */
function DemoCard({ card, index }: { card: Flashcard; index: number }) {
  const [flipped, setFlipped] = useState(false);
  return (
    <button
      type="button"
      onClick={() => setFlipped(!flipped)}
      aria-expanded={flipped}
      className="flex w-full flex-col gap-2 rounded-xl p-5 text-left transition"
      style={{ background: S.bg, border: `1px solid ${flipped ? S.primary : S.border}` }}
    >
      <span className="flex items-start justify-between gap-3">
        <span className="text-sm font-medium" style={{ color: S.text }}>
          {card.question}
        </span>
        <span className="mono tnum shrink-0 text-xs leading-6" style={{ color: S.muted }}>
          {index + 1}
        </span>
      </span>
      <span className="text-sm leading-relaxed" style={{ color: flipped ? S.accent : S.muted }}>
        {flipped ? card.answer : "Tap to see the answer"}
      </span>
    </button>
  );
}

/** Drawn under a failed press, and only once /api/health/ai has said "down". */
const AI_DOWN =
  "This is on our side, not your connection or your notes. Making cards is paused for everyone right now; what you pasted is still in the box.";

export default function UseCaseDemo({ copy }: { copy: UseCaseDemoCopy }) {
  const [notes, setNotes] = useState("");
  const [streaming, setStreaming] = useState(false);
  const [title, setTitle] = useState("");
  const [cards, setCards] = useState<Flashcard[]>([]);
  const [error, setError] = useState<string | null>(null);
  /**
   * The code the route refused with, beside the sentence it wrote. Null until
   * a press is refused and null again at the next press, so arriving on one of
   * these five pages asks the health route nothing, and a cap or a paste that
   * is too short (neither is an outage code) never does.
   */
  const [failCode, setFailCode] = useState<string | null>(null);
  const aiDown = useAiDown(isAiOutageCode(failCode) && error !== null);
  /** Whether this browser let us keep the pack for the account they may make. */
  const [carried, setCarried] = useState(true);
  /** Read once, at the press — see `generate`. */
  const [known, setKnown] = useState(false);
  const leadFired = useRef(false);
  // A visitor who navigates away mid-generation stops being billed for it.
  const leaveSignal = useLeaveSignal();

  const hint = demoNotesHint(notes);
  const settled = cards.length > 0 && !streaming;

  async function generate() {
    const typed = notes;
    if (demoTooShort(typed)) {
      // Not the hint's own sentence again six pixels above it: the hint counts
      // down passively, this says why the press did nothing.
      setError(`Not enough here to make cards from yet — about ${demoCharsToGo(typed)} more characters.`);
      setFailCode(null);
      return;
    }

    // Everything declarable is declared before the flag goes up: between the
    // raise and the `try` that clears it, nothing may throw, or the button
    // stays disabled with no way back (tests/stuck-button.test.ts). The
    // closure's own body runs later, inside the read loop, which is why the
    // rule blanks it.
    const acc = { title: "", cards: [] as Flashcard[] };
    const absorb = (parsed: unknown) => {
      const obj = parsed as GenItem;
      if (!obj || typeof obj !== "object") return;
      if (obj.t === "title") {
        const heading = coerceTitle(obj.title, "");
        if (!heading) return;
        acc.title = heading;
        setTitle(heading);
      } else if (obj.t === "card") {
        // Coerced, not cast. A malformed line costs this visitor one card
        // rather than the demo — and this is the first thing they ever see us
        // do. See lib/pack-shape.ts.
        const card = coerceCard(obj);
        if (!card) return;
        acc.cards.push(card);
        setCards([...acc.cards]);
      }
    };
    // A key-shape read of localStorage, so it costs no network and imports no
    // Supabase client onto a page that is otherwise static. It answers "has
    // this browser ever been signed in", which is all the button under the
    // cards needs to know — and it is read here, in a handler, rather than
    // during render, where it would disagree with the server's HTML.
    const reader = authHint();

    setKnown(reader === "in");
    setError(null);
    setFailCode(null);
    setTitle("");
    setCards([]);
    setCarried(true);
    setStreaming(true);
    try {
      const res = await fetchWithDeadline(
        "/api/try",
        {
          method: "POST",
          signal: leaveSignal(),
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ notes: typed }),
        },
        { ms: AI_REQUEST_DEADLINE_MS, message: TIMED_OUT },
      );

      if (!res.ok) {
        // Only on the failure branch: `readApi` reads the whole body, and on a
        // success that body is the stream below.
        const failure = await readApi(res);
        if (!failure.ok) {
          // First-party only — `demo_refused` is not in PIXEL_EVENTS — and
          // tagged with the code rather than the sentence, because a cap doing
          // its job and a provider being down are two different things to
          // learn from this page.
          track("demo_refused", { refusalCode: failure.code ?? undefined });
          setFailCode(failure.code ?? null);
          throw new UserFacingError(
            failure.status === 413
              ? `That paste is longer than the demo reads. Trim it to about ${TRY_MAX_CHARS} characters.`
              : // The route's own English sentence. `apiErrorMessage` is the
                // translated path and wants a `t` this component may not have.
                failure.error ?? FAILED,
          );
        }
        throw new Error(`${res.status} with a body that read as success`);
      }
      if (!res.body) throw new Error("200 with no body to read");

      const stream = res.body.getReader();
      const decoder = new TextDecoder();
      const items = createJsonObjectStream(absorb);
      for (;;) {
        const { done, value } = await readWithStallDeadline(stream, undefined, TIMED_OUT);
        if (done) break;
        items.push(decoder.decode(value, { stream: true }));
      }
      items.push(decoder.decode());
      items.flush();
      if (acc.cards.length === 0) throw new Error("stream carried no usable card");

      if (reader === "out") {
        // The cards, kept where /claim can find them after the account exists.
        // `savePendingPack` writes and reads back, so a browser that refused
        // the write says so here — on the screen holding the cards, where they
        // can still be copied — rather than on /claim, which is after the
        // signup and too late.
        setCarried(savePendingPack({ title: acc.title || "Untitled pack", flashcards: acc.cards }));
        // The same event /try fires for the same action, so the demo's real
        // reach is one number rather than two. Latched: a second paste in the
        // same visit is not a second stranger.
        if (!leadFired.current) {
          leadFired.current = true;
          track("lead");
        }
      }
    } catch (err) {
      console.error("[use-case demo] generation failed:", err);
      setError(userMessage(err, FAILED));
    } finally {
      setStreaming(false);
    }
  }

  return (
    <div className="mt-10 rounded-2xl p-6 sm:p-8" style={{ background: S.surface, border: LINE }}>
      <h2 className="font-display text-2xl font-bold leading-tight sm:text-3xl" style={{ color: S.text }}>
        {copy.heading}
      </h2>
      <p className="mt-2 max-w-[var(--measure)] text-sm leading-relaxed" style={{ color: S.muted }}>
        {copy.note}
      </p>

      <label htmlFor="usecase-demo-notes" className="mt-6 block text-sm font-medium" style={{ color: S.accent }}>
        {copy.label}
      </label>
      <textarea
        id="usecase-demo-notes"
        value={notes}
        onChange={(e) => setNotes(e.target.value)}
        rows={6}
        disabled={streaming}
        aria-describedby="usecase-demo-hint"
        placeholder={copy.placeholder}
        className="mt-2 w-full rounded-lg px-4 py-3 text-sm leading-relaxed outline-none transition-colors disabled:opacity-60"
        style={{ background: S.bg, border: LINE, color: S.text }}
      />
      {/* Always rendered, always the same element: a hint that appears and
          disappears is an `aria-describedby` that points at nothing half the
          time. */}
      <p id="usecase-demo-hint" className="mt-2 text-xs leading-relaxed" style={{ color: S.muted }}>
        {hint?.kind === "short"
          ? `About ${hint.needed} more characters to go.`
          : hint?.kind === "long"
            ? `Only the first ${hint.limit} characters are read.`
            : "Six flashcards come back. No account, no email, nothing to install."}
      </p>

      <div className="mt-4 flex flex-wrap items-center gap-4">
        <button
          type="button"
          onClick={() => void generate()}
          disabled={streaming}
          className="btn-glow inline-flex items-center justify-center gap-2 px-5 py-3 text-base disabled:opacity-60"
        >
          {streaming ? "Making your cards…" : "Make my flashcards"}
          {!streaming && <Icon name="arrowRight" aria-hidden size={16} weight={2.25} />}
        </button>
        <Link href="/try" className="py-2 text-sm no-underline hover:underline" style={{ color: S.prose }}>
          Or open the full demo — it also reads a photo of a page
        </Link>
      </div>

      {error && (
        <p role="alert" className="mt-3 text-sm leading-relaxed" style={{ color: "#F87171" }}>
          {error}
        </p>
      )}
      {/* "Try again in a moment" reads as the visitor's connection or their
          notes. Once the health route has said the AI is down, say whose side
          it is on. English like the rest of this component, which has no `t`;
          `notes` is not touched by a failure, so the paste really is kept. */}
      {aiDown && <AiDownNote className="mt-3" text={AI_DOWN} />}

      {cards.length > 0 && (
        <div className="mt-8">
          <h3 className="font-display text-lg font-bold tracking-tight" style={{ color: S.text }}>
            {title || "Your cards"}
          </h3>
          <div className="mt-4 grid gap-3 sm:grid-cols-2">
            {cards.map((card, i) => (
              <DemoCard key={`${i}-${card.question}`} card={card} index={i} />
            ))}
          </div>

          {settled && (
            <div
              className="mt-6 rounded-xl p-5 text-center"
              style={{
                background: "color-mix(in srgb, var(--primary) 8%, var(--bg))",
                border: "1px solid color-mix(in srgb, var(--primary) 30%, var(--bg))",
              }}
            >
              {/* Counted, not asserted. A stream that stops after the fourth
                  card leaves four, and a heading with a 6 written into it
                  would be the one line on the page a reader can check and
                  catch out. */}
              <p className="font-display text-lg font-bold tracking-tight" style={{ color: S.text }}>
                {known
                  ? `${cards.length} cards, ready to save`
                  : carried
                    ? `Keep these ${cards.length} cards`
                    : `${cards.length} cards — copy them before you go`}
              </p>
              <p className="mx-auto mt-2 max-w-md text-sm leading-relaxed" style={{ color: S.muted }}>
                {known
                  ? "You already have an account — open the uploader and build the full pack from the same notes."
                  : carried
                    ? "A free account takes a moment and these cards land in it. No card, no trial."
                    : "This browser will not hold them for us, so they will be gone when this page closes."}
              </p>
              <Link
                href={known ? "/upload" : signupPath("/claim")}
                className="btn-glow mt-4 inline-flex items-center justify-center gap-2 px-5 py-3 text-base no-underline"
              >
                {known ? "Open the uploader" : "Create a free account"}
                <Icon name="arrowRight" aria-hidden size={16} weight={2.25} />
              </Link>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
