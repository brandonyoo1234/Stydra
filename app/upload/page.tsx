"use client";

import Link from "next/link";
import { useState, useEffect, useRef, Suspense } from "react";
import { copyText, reportCopy, type CopyState } from "@/lib/clipboard";
import { readStashedPack } from "@/lib/pending-pack";
import PendingPackBanner from "@/components/PendingPackBanner";
import { readPendingNotes, clearPendingNotes } from "@/lib/pending-notes";
import { readTryTopic, clearTryTopic, tryTopicOnArrival } from "@/lib/try-topic";
import { clearCheckoutDraft, saveCheckoutDraft, takeCheckoutDraft } from "@/lib/checkout-draft";
import { clearUploadDraft, readUploadDraft, restorableDraft, saveUploadDraft } from "@/lib/upload-draft";
import {
  carryBesideHeldPack, clearUnsavedPack, findSavedPackRow, savedPackOnArrival, topicBoxAfterNewPack, readUnsavedPack, restorableUnsavedPack,
  savedLookupFor, savePackOnce, saveUnsavedPack, unsavedPackFresh, unsavedPackWritten, unsavedWriteDue,
  UNSAVED_PACK_BEAT_MS, UNSAVED_PACK_RECHECK_MS,
  type SavedPackRow, type UnsavedPack,
} from "@/lib/unsaved-pack";
import {
  clearLastSavedPack, lastSavedAfterLookup, lastSavedAfterRun, lastSavedAtFirstPaint, lastSavedForAccount, lastSavedRowOnArrival,
  readLastSavedPack, writeLastSavedPack,
  type LastSavedPack,
} from "@/lib/last-saved-pack";
import { afterMountRead, checkoutStash, isPaid, justPaid, paidPlanName } from "@/lib/paid-return";
import { arrivalWall, freeCapReached } from "@/lib/free-cap";
import {
  carryFromArrival,
  carryOnFire,
  settleCarriedTopic,
  type CarryScreen,
} from "@/lib/pending-topic";
import { useRouter, useSearchParams } from "next/navigation";
import { supabase, getAuthHeaders } from "@/lib/supabase";
import { sharedGetUser } from "@/lib/shared-user";
import { sampleNotesLocale, samplePackLocale } from "@/lib/sample-match";
import { openSamplePack, samplePackHref } from "@/lib/open-demo-pack";
import { S } from "@/lib/theme-tokens";
import { NavLogo } from "@/components/NavLogo";
import { UpgradePrompt } from "@/components/UpgradePrompt";
import { DemoPackOffer } from "@/components/DemoPackOffer";
import { useI18n } from "@/app/language-provider";
import { createJsonObjectStream } from "@/lib/jsonl-stream";
import { STOPPED_T, TRUNCATED_T } from "@/lib/pack-stream";
import { formatFileSize, overUploadLimit, readInBrowser } from "@/lib/upload-limits";
import { decodeNotesBytes } from "@/lib/notes-file-decode";
import { unsupportedHintFor } from "@/lib/unsupported-file-hint";
import { readPdfInBrowser, type ExtractedText } from "@/lib/pdf-in-browser";
import { formatList } from "@/lib/i18n/format";
import { uploadModeFrom, type UploadMode } from "@/lib/upload-mode";
import { imageFormats } from "@/lib/image-mime";
import { readingStatusKey, uploadFileKind, UPLOAD_ACCEPT } from "@/lib/upload-file-kind";
import { listenForFiles } from "@/lib/file-drop";
import { alreadyRead, ignoredFor, sortPicked, textNotesIn, NOTES_FILE_READ_BYTES, type Ignored, type ReadBatch } from "@/lib/picked-files";
import {
  notesHint,
  canGenerate,
  tooLittleMaterial,
  NOTES_MIN_CHARS,
  TOPIC_MAX_CHARS,
  TOPIC_MIN_CHARS,
  topicFits,
  cutAtBoundary,
  looksLikeTopic,
  MAX_NOTES_CHARS,
} from "@/lib/notes-limits";
import { cutShortTail, isStillCutShort } from "@/lib/extraction-tail";
import { readApi, apiErrorMessage, type ApiResult } from "@/lib/api-response";
import {
  fetchWithDeadline,
  readWithStallDeadline,
  AI_REQUEST_DEADLINE_MS,
  UPLOAD_DEADLINE_MS,
} from "@/lib/fetch-deadline";
import { useLeaveSignal } from "@/lib/leave-signal";
import { UserFacingError, userMessage } from "@/lib/user-error";
import { isAiOutageCode, useAiDown } from "@/lib/use-ai-health";
import { AiDownNote } from "@/components/AiDownNote";
import { nothingArrivedKey, pressedOffline } from "@/lib/upload-press";
import { useSingleFlight } from "@/lib/single-flight";
import { track } from "@/lib/pixel-boot";
import { trackFirstPack } from "@/lib/first-pack";
import { saveSourceText } from "@/lib/pack-source";
import { useFunnelOnce } from "@/lib/use-funnel";
import { CheckoutLink } from "@/components/CheckoutLink";
import { CheckoutTrust } from "@/components/CheckoutTrust";
import { YearlyAlt } from "@/components/YearlyAlt";
import { claimsCutCards } from "@/lib/upload-offer-truth";
import { isStudyable } from "@/lib/review-queue";
import { StartStudyingBar } from "@/components/StartStudyingBar";
import { usePackReadyFocus } from "@/lib/pack-ready-focus";
import { HOLD_ATTR, HOLD_CARD, HOLD_ROW } from "@/lib/hold-place";
import { useHoldPlace } from "@/lib/use-hold-place";
import { firstPaymentOf, PRICE_KEY } from "@/lib/launch-price";
import { PLAN_CARDS, PLAN_PACK_QUOTA } from "@/lib/plan";
import { saveExamDate } from "@/lib/profile";
import { clearExamIntent, readExamIntent } from "@/lib/exam-intent";
import { localDateKey } from "@/lib/dates";
import { readAllowance, refundOne, spendOne, type Allowance } from "@/lib/usage-month";
import { ownsAnyPack } from "@/lib/owns-pack";
import { usePlanRefresh } from "@/lib/use-plan-refresh";
import UsageMeter from "@/components/UsageMeter";
import LastFreePack from "@/components/LastFreePack";
import { wroteNothing } from "@/lib/wrote";
import { stamp, type PendingWrite } from "@/lib/autosave";
import { editWrite, type EditDraft } from "@/lib/upload-autosave";
import { MOVED_BY_HAND, revealsCards } from "@/lib/reveal-cards";
import { scrollBehavior } from "@/lib/reduced-motion";
import { bringIntoReach, tabPress, useBelowSm } from "@/lib/upload-box-reach";
import { UploadTabLabel } from "@/components/UploadPhoneHeader";
import { NOT_A_SENTENCE } from "@/lib/field-keyboard";
import { isSubmitEnter } from "@/lib/keyboard";
import { Icon } from "@/components/Icon";
import { ModelProse } from "@/components/ModelProse";
import {
  coerceCard,
  coerceConcept,
  coerceStep,
  coerceTitle,
  flashcardsAsText,
  isEmptyPack,
  type Flashcard,
  type KeyConcept,
  type StudyStep,
} from "@/lib/pack-shape";
import { downscalePhotos } from "@/lib/photo-downscale";



/**
 * Which offer this screen's price is, on both halves of shown→checkout.
 *
 * /upload and /pack were the only two price surfaces sending the impression
 * and the click untagged, and they are the two with the most traffic. The
 * other offers on this page carry their own labels — UpgradePrompt files
 * "quota_prompt" and LastFreePack files "last_free_pack" — so this one names
 * the inline "Pro would make {n} cards" line and nothing else.
 */
const SURFACE = "upload_offer";

/**
 * How long a keystroke waits before it becomes a write. Long enough that typing
 * a sentence is one save rather than forty, short enough that by the time a
 * student has moved their hand to the next card it has already happened.
 */
const AUTOSAVE_MS = 700;

/** The four columns this screen can change. */
type PackUpdate = {
  title: string;
  study_guide: StudyStep[];
  key_concepts: KeyConcept[];
  flashcards: Flashcard[];
};

/**
 * One place that says what a pack write looks like, used by the insert at
 * generation time and by every autosave after it. `stamp` compares payloads as
 * JSON, so the same four values in a different key order are a different string
 * and would make the very first autosave rewrite an unchanged pack.
 */
function packUpdate(
  title: string,
  studyGuide: StudyStep[],
  keyConcepts: KeyConcept[],
  flashcards: Flashcard[],
): PackUpdate {
  return { title, study_guide: studyGuide, key_concepts: keyConcepts, flashcards };
}

/**
 * Send one pending write; say whether the row actually changed.
 *
 * Module scope on purpose. The two effects below both call it, and a function
 * declared in the component body changes identity on every render — which
 * either lands in a dependency array and re-arms the debounce forty times a
 * sentence, or gets left out of one and goes stale.
 */
async function sendEdits(w: PendingWrite<PackUpdate>): Promise<boolean> {
  try {
    const result = await supabase.from("packs")
      .update(w.payload)
      .eq("id", w.target)
      .eq("user_id", w.owner)
      .select("id");
    return !wroteNothing(result);
  } catch {
    return false;
  }
}

/** A pack on this screen that has no row yet, and the account it is for. */
type HeldPack = { uid: string; pack: UnsavedPack };

/**
 * Put the pack this screen is holding on the device (lib/unsaved-pack.ts).
 *
 * Module scope for the reason `sendEdits` is: the effect that calls it on the
 * way out is registered once. It reads the ref when it runs, so what is kept
 * is what is on screen then. Nothing held, nothing written.
 */
function keepHeld(held: { current: HeldPack | null }, liveAt: number | null): void {
  if (held.current) saveUnsavedPack(held.current.uid, unsavedPackWritten(held.current.pack, liveAt));
}

// Streamed JSONL item shapes emitted by /api/generate when { stream: true }.
type GenItem =
  | { t: "title"; title: string }
  | { t: "step"; step: number; heading: string; content: string }
  | { t: "concept"; term: string; definition: string }
  | { t: "card"; question: string; answer: string }
  // Always last when it appears: the answer hit its ceiling before the pack
  // ended. It arrives appended to whatever object the ceiling cut in half, and
  // survives because the parser steps over a candidate that never closes and
  // rescans what's behind it.
  | { t: typeof TRUNCATED_T }
  // Also always last, and never with the one above: the provider went away
  // before the model finished, which is the connection dropping by another
  // name, and gets the same answer.
  | { t: typeof STOPPED_T };


/**
 * The tabs, from the one place that names them — the search landing pages build
 * themselves around the same three values, and this used to be a second
 * declaration of them with nothing checking the two agreed.
 */
type InputMode = UploadMode;

const MAX_PHOTOS = 5;

/**
 * The two carry-over notices, in one colour.
 *
 * Amber and not red, in both: nothing failed, and what to do instead is the
 * second half of every sentence in them. Shared so the pair cannot drift into
 * looking like two different kinds of news.
 */
const CARRY_NOTICE = { background: "color-mix(in srgb, #F59E0B 12%, var(--bg))", border: "1px solid #F59E0B" };
const CARRY_TEXT = { color: "#F59E0B" };

/**
 * Which extraction route handles this file.
 *
 * Asked of the kind rather than of the mime and the filename again, so the
 * route this is sent to and the sentence shown while it goes cannot disagree
 * about what it is — see lib/upload-file-kind.ts. Anything unrecognised keeps
 * going to the image route, which is where it went before; `acceptFiles` only
 * ever stores files it has already recognised, so nothing arrives there.
 */
function routeFor(f: File) {
  const kind = uploadFileKind([f]);
  if (kind === "pdf") return "/api/extract-pdf";
  if (kind === "office") return "/api/extract-doc";
  return "/api/extract-image";
}

/**
 * The saved-pack row is the first thing in the form and the only thing on the
 * screen that says the pack still exists — and a reload or a Back puts the
 * window back where it was scrolled to, which on a pack is somewhere down the
 * cards. Measured at 320x568 after a reload: the row sat 136 px above the top
 * edge and the screen opened on the empty notes box, exactly what the row is
 * there to explain. So the moment it is drawn, the page is at its top. A
 * module-level function, so React calls it when the row mounts and not on each
 * render: somebody who has scrolled down to type is not pulled back up.
 *
 * The row is on screen from the first render now, which on a reload is before
 * the browser puts the old scroll back — measured at 320x568 in Sinhala, the
 * window was returned to 400 px after this had run and the row sat 328 px
 * above the top edge. So while the row is up the browser is told not to
 * restore a scroll for this entry, and told to again when the row goes (React
 * calls this with null). Wrapped, because a webview may refuse the write.
 */
function showFromTop(row: HTMLElement | null): void {
  try { window.history.scrollRestoration = row ? "manual" : "auto"; } catch { /* the scroll below still runs */ }
  if (row) window.scrollTo(0, 0);
}

/**
 * `useSearchParams` suspends, and a static page that calls it from a client
 * component fails the production build without a boundary above it — see
 * node_modules/next/dist/docs/01-app/03-api-reference/04-functions/use-search-params.md.
 * Same shape as /onboarding. No fallback: /upload is behind the sign-in gate,
 * so the pre-hydration HTML is never what anyone reads.
 */
export default function UploadPage() {
  return (
    <Suspense>
      <UploadForm />
    </Suspense>
  );
}

function UploadForm() {
  const leaveSignal = useLeaveSignal();
  const { locale, t } = useI18n();
  const router = useRouter();
  const searchParams = useSearchParams();
  /**
   * What the visitor said they were bringing, if a link said so.
   *
   * `/pdf-to-flashcards` is headlined "Turn a PDF into flashcards" and its
   * first step reads "Upload the PDF — drag it in"; its button now carries
   * `?mode=pdf` through signup so that promise is still being kept on arrival.
   * Before this, every route into this page — the landing pages, a bookmark,
   * the nav — opened the textarea, and the one visitor who had already told us
   * exactly what they had was treated the same as the one who hadn't.
   *
   * Read once, as the initial value rather than in an effect: setting it after
   * the first paint would show the wrong tab and then swap it, and a student
   * who started typing in that first frame would lose what they typed.
   * Unrecognised values fall back to text rather than rendering a tab row with
   * nothing under it.
   */
  const [mode, setMode] = useState<InputMode>(
    () => uploadModeFrom(searchParams.get("mode")) ?? "text",
  );
  /**
   * They made an account to keep a pack, and it isn't here.
   *
   * /claim sends them with `?carry=lost` when the browser didn't hold the demo
   * pack through signup — lib/pending-pack.ts lists the ways that happens, and
   * /try can only see some of them before they leave. The ones it can see it
   * sends here itself, without the round trip through a claim with nothing in
   * it: `CARRY_LOST_SIGNUP` in app/try/page.tsx. Without this they arrive
   * on the front door of the product looking at an empty box, having just been
   * promised the opposite, and nothing on the page acknowledges it.
   *
   * Read once as the initial value like `mode` above, not in an effect: an
   * effect paints the bare form and explains it a frame later, which is the
   * frame they decide this didn't work.
   */
  const [carryLost] = useState(() => searchParams.get("carry") === "lost");
  /**
   * They made an account to keep a pack, and it's here — it just isn't theirs
   * to keep.
   *
   * The other half of `carryLost`, and the reason it is a second flag rather
   * than a second sentence under the same one. lib/pending-pack.ts refuses a
   * stash that was written while this account already existed, because the key
   * has nobody's name on it and a school computer is shared — and /claim then
   * sent that visitor here under a banner saying this browser didn't keep
   * their pack. It kept it. It is sitting in localStorage while the sentence
   * denies it, which is the one kind of wrong a student can catch us in.
   *
   * Read at first render like the two above, for the same reason.
   */
  const [carryNotYours] = useState(() => searchParams.get("carry") === "notyours");
  /* Neither banner is told to the server, and the `carry` field that used to
     tell it is gone from the generation below.

     It was there to stop /api/generate folding the anonymous /try demo into
     this account: the fold found the demo by IP, which behind a campus or
     carrier NAT is precisely the visitor standing here, and it charged a pack
     for cards nobody received. Both halves of that have since gone —
     `claimAnonPack` claims by the signed cap cookie and nothing else, and it
     writes no `api_usage` row at all, because the demo is a preview of the
     first pack rather than one of the free plan's three. Nothing is left to
     suppress, and the route never grew a reader: it was a field on every
     generation this screen sent that no code anywhere looked at.

     The leak is still counted, just below, where it is a first-party event
     about how many people lose the pack rather than an instruction to a
     route. */
  // The stashed cards are the only thing this screen can honestly offer that
  // visitor: not their pack, but the text of it, in one press, into the box
  // directly below. Same state machine as every other copy control in the app
  // — see lib/clipboard.ts on why the label waits for the write to resolve.
  const [carryCopied, setCarryCopied] = useState<CopyState>("idle");
  const carryCopyTimer = useRef<number | null>(null);
  /**
   * The lost carry-over, counted.
   *
   * `claim_lost` is first-party only — it has no Meta name and never will,
   * because it is the opposite of a conversion. It is the size of the leak:
   * how many of the people who watched /try build a pack, and cared enough to
   * make an account for it, arrived here without it. There is no way to read
   * that off any other event, and it is the number that decides whether the
   * carry-over is worth engineering further or whether the answer is to stop
   * relying on it.
   *
   * Fired here rather than in /claim because there are two ways in and only
   * one goes through a claim: `CARRY_LOST_SIGNUP` in app/try/page.tsx sends
   * the visitor straight here when the demo can already see the pack is gone.
   * This screen is where both arrive.
   */
  const claimLostLogged = useRef(false);
  useEffect(() => {
    if (!carryLost || claimLostLogged.current) return;
    // A ref, because React runs effects twice in development and the log
    // should not be counting how the app was built.
    claimLostLogged.current = true;
    track("claim_lost");
  }, [carryLost]);
  // The pending countdown is this component's to cancel: a press seconds
  // before they navigate away would otherwise land on nothing.
  useEffect(
    () => () => {
      if (carryCopyTimer.current !== null) window.clearTimeout(carryCopyTimer.current);
    },
    [],
  );
  /**
   * Put the refused pack where this visitor's own hands can reach it.
   *
   * Copy rather than a link to it: it is not their pack — that is the whole
   * finding — so the one thing we can honestly do is hand over the text and
   * let them paste it into the box below, which is the same offer /try makes
   * when it can see the browser won't carry a pack. Read at press time rather
   * than held in state, because the seven-day rule may have thrown it away
   * between the render and the press, and a button that says "Copied!" over an
   * empty clipboard is the second lie in a row for this visitor.
   */
  async function copyStashedCards() {
    const stash = readStashedPack();
    const text = stash ? flashcardsAsText(stash.title, stash.flashcards) : "";
    const ok = text !== "" && (await copyText(text));
    reportCopy(carryCopyTimer, setCarryCopied, ok ? "ok" : "failed");
  }
  const carryCopyLabel =
    carryCopied === "ok"
      ? t("pack.copied")
      : carryCopied === "failed"
        ? t("pack.copyFailed")
        : t("upload.carryCopy");
  /**
   * The notes they typed on /try, carried through signup into this box.
   *
   * The third carry-over story and the only one that is about the input
   * rather than the output. When the demo refuses a real paste — the daily
   * ceiling, the per-IP hourly cap, a provider outage — the only way forward
   * /try can offer is an account, and following it used to throw the notes
   * away: they arrive here, at an empty textarea, holding nothing, having
   * just been asked to make an account to keep going. /try stashes the draft
   * (lib/pending-notes.ts) and links here with `?draft=try` only when the
   * write actually took, so the mark and the text arrive together or neither
   * does.
   *
   * Read at first render like `mode` and the two carry flags above, and for
   * the same reason: an effect paints the empty box first, and that frame is
   * where a visitor concludes it was lost after all. Safe to read storage
   * here because this subtree is client-rendered — `useSearchParams` above
   * means the prerender emits the Suspense fallback, not this form — so
   * there is no server HTML for the value to disagree with.
   *
   * Only for the demo. What a signed-in student typed before a checkout comes
   * back through lib/checkout-draft.ts, under their own account (see
   * `stashAtCheckout` below). This store is the device's: /try hands it to
   * whoever opens the page signed out.
   */
  const [draftCarried] = useState(() =>
    searchParams.get("draft") === "try" ? readPendingNotes() : null,
  );
  const [notes, setNotes] = useState(draftCarried ?? "");
  /**
   * The subject a stranger typed into /try's topic box, on the same arrival.
   *
   * A visitor whose whole demo was one subject has no notes for the line above
   * to carry: they landed here, one press after "now build the full one", on
   * an empty notes box with a 200-character floor. So the subject crosses the
   * signup in its own device key (lib/try-topic.ts) and opens the topic field
   * below with itself in it, Generate under the thumb.
   *
   * Only at the same `?draft=try` mark, and only when no notes came with it —
   * `tryTopicOnArrival` is the whole rule. And it only ever fills the field.
   * This is not onboarding's `?draft=topic`, whose student pressed Build:
   * nobody has pressed anything for this one, and a pack is a third of a free
   * month, so nothing here sets `topicCarry` and nothing starts a run.
   *
   * Read at first render for the reason `draftCarried` is, and not taken as it
   * is read: a reload must find it again. It goes when a pack saves.
   */
  const [tryTopicCarried] = useState(() => tryTopicOnArrival({
    draftMark: searchParams.get("draft"),
    notesCarried: draftCarried,
    read: () => readTryTopic(),
  }));
  // For the mount effect, which runs once and reads it after the account is:
  // notes carried in from /try outrank a draft left here (lib/upload-draft.ts).
  const carriedFromTry = useRef(draftCarried !== null || tryTopicCarried !== null);
  // Spent once a pack built from it has saved — not on being shown. A reload,
  // a failed generation, or a back-and-forth to the pack page would otherwise
  // find the box empty again. Leaving it after the save would refill this box
  // on a later visit with notes already used, so both save paths below wipe it.
  const [youtubeUrl, setYoutubeUrl] = useState("");
  /**
   * A pack from a topic, for the student who has no notes to give.
   *
   * An inline state of the notes tab rather than a fourth tab: the tab list is
   * what `?mode=` and the landing pages link into (lib/upload-mode.ts), and a
   * fourth label is a second row of tabs on a 320px phone. Closed by default
   * and on every "New pack", so the notes box stays the front door; the notes
   * already typed stay in `notes` while it is open, for "I have notes after
   * all" to give back.
   */
  const [topicOpen, setTopicOpen] = useState(tryTopicCarried !== null);
  const [topic, setTopic] = useState(tryTopicCarried ?? "");
  /**
   * Whether the pack on screen was built from a topic. Fixed when a generation
   * starts, because the retry-save below runs later against whatever the form
   * holds by then. A topic pack writes no `source_text`: the quiz and the tutor
   * read that column as the student's own notes, and a topic is not notes. Nor
   * does it spend a draft carried in from /try — those notes were not used, and
   * they are still in the box for the next pack.
   */
  const builtFromTopic = useRef(false);
  /**
   * The same fact for the screen, which can't read a ref while it renders.
   * A topic has no notes to read, so its first line while the model works is
   * /try's "Choosing what to cover…", not "Reading your material…".
   */
  const [runIsTopic, setRunIsTopic] = useState(false);
  /**
   * Whether this arrival is onboarding's "Build my first pack on this".
   *
   * A student who answered "What are you studying?" on the screen after
   * signup has already pressed Build, so this page opens topic mode with
   * their subject in it and starts the pack itself rather than asking a
   * second time. The subject is not in the address — `funnel_events.path`
   * records query strings, and it is their own words — so the mark says
   * only that one is waiting, and lib/pending-topic.ts holds it for the
   * account.
   *
   * Read at first render, as `draftCarried` is, and kept in a ref because the
   * mount effect below is where it is used and that effect runs once: the
   * mark is a fact about how they got here, not something to follow. Without
   * it nothing on this page reads the stash, whatever the stash holds.
   */
  const topicArrival = useRef(searchParams.get("draft") === "topic");
  /**
   * What to do with a subject carried in from onboarding, once the mount's
   * reads have answered: nothing, start the pack, or hold it on screen.
   *
   * "hold" is every case where starting on the student's behalf would be a
   * guess — the month's count didn't come back, the plan read failed and the
   * page cannot say what they have left, the allowance read threw, or
   * `getUser()` never named an account to read for. Their subject is in the
   * box, topic mode is open and Generate has focus, so one press does what the
   * automatic start would have done, with the server deciding.
   *
   * Set in exactly two places, both in the mount effect: `settleCarriedTopic`,
   * which answers on every way out of the allowance read, and the no-user
   * path, which can only hold. See lib/pending-topic.ts.
   */
  const [topicCarry, setTopicCarry] = useState<"none" | "start" | "hold">("none");
  /**
   * The latch on the automatic start, on top of the stash being taken as it
   * is read.
   *
   * Either one alone is nearly enough. The stash is gone the moment it is
   * read, so a reload or the back button finds nothing to start from; but the
   * effect that starts it runs again whenever its inputs change, and one
   * generation on the free plan is a third of the student's month. So the
   * start is also a one-way switch, thrown before the call is made.
   */
  const topicStarted = useRef(false);
  // The finished pack on screen is one this screen put back, not one it made:
  // the one arrival that does not take the focus (lib/pack-ready-focus.ts).
  const packPutBack = useRef(false);
  /**
   * The subject exactly as it was put on screen, and null until one is.
   *
   * What the automatic turn compares the box against when it fires: a subject
   * the student has since edited is theirs now, not the arrival's, and neither
   * gets started nor has the caret pulled away from it (`carryOnFire`). Stays
   * null for a subject kept behind "No notes?" because the student had moved
   * before it was taken. There is no automatic turn for that one.
   */
  const topicCarried = useRef<string | null>(null);
  /**
   * The carried subject, while it waits behind a pack this visit put back: the
   * form it was put in is not drawn until "+ New pack", which hands it over.
   * Spent by any run, since a run is the student's newer answer.
   */
  const topicBehindPack = useRef<string | null>(null);
  /** Where focus goes when a carried subject is held rather than started. */
  const topicGenerateButton = useRef<HTMLButtonElement>(null);
  /**
   * The notes box, for a press on the notes tab that is already showing it —
   * see `tabPress` in lib/upload-box-reach.ts. On a 320px phone a new
   * account's box arrived under the bottom nav, and the bright green tab above
   * it, the obvious thing to press, did nothing anyone could see.
   */
  const notesBox = useRef<HTMLTextAreaElement>(null);
  /** Set by a notes-tab press that closed the topic entry: the box isn't drawn yet. */
  const notesBoxNext = useRef(false);
  /** Below `sm` the ready-made pack offer goes under the box, not above it. */
  const offerAfterBox = useBelowSm();
  // A PDF (one) or photos of notes (up to MAX_PHOTOS) — never a mix, since the
  // two go to different extraction routes.
  const [docFiles, setDocFiles] = useState<File[]>([]);
  // The selection "Get the text" last read, with the text it put in the box.
  // The files stay selected after a read, so the button under them is held
  // while that text is still there: see `alreadyRead` in lib/picked-files.ts.
  const [readBatch, setReadBatch] = useState<ReadBatch | null>(null);
  /**
   * The form as it stands, for a subject carried in from onboarding to be
   * checked against at the moment it is taken. The take waits on a network
   * read, and a student who tapped another tab or started typing notes in the
   * meantime has answered for themselves (`carryFromArrival`). Starts as the
   * first render, which is the form they arrived on.
   */
  const carryScreen = useRef<CarryScreen>({
    mode, topicOpen, topic, notes, files: docFiles.length, youtube: youtubeUrl,
  });
  useEffect(() => {
    carryScreen.current = { mode, topicOpen, topic, notes, files: docFiles.length, youtube: youtubeUrl };
  }, [mode, topicOpen, topic, notes, docFiles, youtubeUrl]);
  const [streaming, setStreaming] = useState(false);
  // A press on Generate that has been taken and has not reached the stream
  // yet. The run reads the session and this month's count first, and on a slow
  // phone connection those take seconds: without this the form sat untouched
  // with an idle button, the tap looked missed and the second tap was dropped
  // in silence. True from the press to `setStreaming(true)` or to whichever
  // refusal ends the run before it.
  const [starting, setStarting] = useState(false);
  const [extracting, setExtracting] = useState(false);
  /**
   * How many photos are being redrawn right now, and zero the rest of the time.
   *
   * A count rather than a flag because it is what the zone prints: the student
   * picked five photos and the screen can say so before it knows what they
   * weigh, which is the whole of the wait. See `acceptFiles`.
   */
  const [preparing, setPreparing] = useState(0);
  /**
   * Which selection is the current one. A drop can land while the last one is
   * still being redrawn, and the loser of that race must not get to write the
   * zone — or to clear a spinner that belongs to the winner.
   */
  const pickSeq = useRef(0);
  const [error, setErrorText] = useState<string | null>(null);
  /**
   * An edit to an already-saved pack didn't reach Postgres.
   *
   * Its own state rather than a sentence in `error`, because `error` has no
   * surface on the screen this failure happens on. The banner reads it inside
   * `!hasContent`, the "this pack isn't saved" panel reads it inside `!saved` —
   * and an autosave only ever runs once there IS a row, which is the same
   * moment `saved` turns true and `hasContent` turns false-proof. So every
   * `setError` on an edit went to a string nothing rendered: the Save button
   * inside the editor said Save, the write was dropped, and the screen was
   * identical either way. The exact silence the autosave was added to end.
   *
   * A boolean, like `truncated` above, so the words come from `t()` at render
   * and follow a language change.
   */
  const [editFailed, setEditFailed] = useState(false);
  /**
   * The ending of the last extraction that stopped early, or null.
   *
   * Not an error: the extraction worked, it just didn't reach the end of the
   * file. Separate from `error` because both can't be true at once and the
   * student needs to be able to see this one sitting above text they've been
   * given rather than instead of it.
   *
   * The ending rather than a sentence, for two reasons. It was a sentence, and
   * a sentence is frozen in the language it was raised in — the same fix
   * `truncated` below carries. And it was a claim about the notes box that
   * nothing tied to the notes box: select all, paste your own notes, and the
   * warning stayed, now about text the extraction never saw. See
   * lib/extraction-tail.ts for what the ending buys.
   */
  const [cutShortAt, setCutShortAt] = useState<string | null>(null);
  /**
   * What was in the notes box before an extraction took it, or null.
   *
   * Both extraction paths end in `setNotes(text)`, and neither asked. A student
   * who pastes a lecture and then adds a photo of the one diagram in it — which
   * is the flow the photo tab was built for and the one `photoHint` sends
   * people to — pressed the button and watched the paste disappear, with
   * nothing on the screen saying it had ever existed. A textarea has no undo
   * stack across a programmatic write, so this is the undo.
   *
   * Cleared the moment the box is typed in: after that, putting the old notes
   * back would destroy the newer text exactly the way the extraction destroyed
   * the older, and an undo that can lose work is not one.
   */
  const [replacedNotes, setReplacedNotes] = useState<string | null>(null);
  /**
   * What is in the notes box now, for a write that decides later.
   *
   * Nothing on this screen disables the tab row while an extraction runs, and
   * an extraction is an upload that can take a minute off a phone. So the
   * student can switch to the notes tab and start typing mid-flight, and the
   * `notes` the closure above captured is whatever was in the box when they
   * pressed the button — an undo built on that would put back a version from
   * before they started. Same idiom as /voice-tutor.
   */
  const notesRef = useRef(notes);
  useEffect(() => { notesRef.current = notes; }, [notes]);
  /**
   * The draft put back from an earlier visit, as it was put back. What draws
   * "Restored your notes" and its Clear. See lib/upload-draft.ts.
   *
   * Drawn only while the form still holds exactly that: the first edit, an
   * extraction or a topic started from it makes the box what they are writing
   * now, and a Clear beside it would throw that away too. Derived rather than
   * switched off in each of those handlers, so a new way to change the box
   * can't leave the line up by forgetting to.
   */
  const [restoredForm, setRestoredForm] = useState<{ notes: string; topic: string } | null>(null);
  const restored = restoredForm !== null && restoredForm.notes === notes && restoredForm.topic === topic;
  /**
   * Whether the form's text has been spent on a saved pack, so the autosave
   * stops. The notes stay on screen under the pack they built, and saving them
   * again would bring them back into an empty box on the next visit — a pack
   * the student already has, offered to be made twice. A ref, not state: a
   * debounced write already queued reads it when it fires, which may be before
   * the render that carries `saved`. "New pack" turns it back on.
   */
  const draftSpent = useRef(false);
  /**
   * A topic started from the offer under a short paste. The press opens topic
   * mode with the text in it and asks for the start; the effect after
   * `handleGenerate` below makes it, once the render with topic mode open is
   * the one `handleGenerate` runs.
   */
  const topicOfferStart = useRef(false);
  /**
   * The last extraction came back with less material than a pack needs.
   *
   * /api/extract-image returns any photo it got 40 characters out of, and
   * NOTES_MIN_CHARS is 200 — so a photo of a mostly blank page, a slide with
   * one title on it, or a scan the model could barely read all landed as a
   * success. What the student saw was their file "read", a nearly empty box,
   * and a Generate button that would not press, explained by a line asking for
   * more characters: an instruction aimed at a paste, given to somebody whose
   * material is on paper. This is what lets the screen blame the file instead.
   */
  const [thinExtract, setThinExtract] = useState(false);
  /**
   * The files in the last selection this screen is not going to read.
   *
   * The files and the reason rather than a sentence, for the reason
   * `cutShortAt` holds an ending and `truncated` holds a boolean: a sentence
   * built here is frozen in the language it was raised in, and this one is
   * raised while the student is still at the picker. See lib/picked-files.ts
   * for what this used to be — nothing, in both of the cases it covers.
   */
  const [ignored, setIgnored] = useState<Ignored<File>[]>([]);
  /**
   * The pack below is the start of one, not all of one.
   *
   * The same class of thing as `notice` — succeeded, but not all the way — and
   * deliberately not the same state, because `notice` renders inside the input
   * form and this has to render over the finished pack, which is the screen
   * that replaced it. A boolean rather than a sentence so the words come from
   * `t()` at render and follow a language change like everything else.
   */
  const [truncated, setTruncated] = useState(false);
  /**
   * That this is the first pack this account has ever generated.
   *
   * The server's answer, off the response header, not a guess made here. It is
   * a lifetime fact — `isFirstFreePack` counts generate rows ever — and this
   * page has no way to reach it: `usage` is the calendar-month meter, reset at
   * midnight UTC on the 1st, and the card count on screen is the model's
   * opinion of the source material.
   */
  const [firstEverPack, setFirstEverPack] = useState(false);
  // Which quota (if any) the last error was about. Kept separate from `error`
  // so the upgrade CTAs never depend on matching English message text — that
  // broke the moment the message became translatable.
  // Only "free": Pro and Max have no finite pack quota, so the server can never
  // refuse a paid plan here — see PLAN_PACK_QUOTA in lib/plan.ts.
  const [quota, setQuota] = useState<"free" | null>(null);
  /**
   * The sentence of the last failure whose code said the model did not answer
   * (`ai_unavailable`, `ai_busy`), kept beside `error` and not inside it.
   *
   * "Couldn't reach the AI just now. Try again in a moment." is right for a
   * blip and wrong for an outage that lasts hours: it reads as the student's
   * connection, and three presses get the same line three times. So while that
   * sentence is the one on screen, and only then, /api/health/ai is asked
   * (lib/use-ai-health.ts), and if it says the AI is down a second line under
   * the alert says whose side this is on.
   *
   * Compared by sentence so nothing has to be cleared: `setError` keeps its
   * two arguments and its nineteen callers, and any other failure, or no
   * failure, is a different string and takes the line away by itself.
   */
  const [aiFailure, setAiFailure] = useState<string | null>(null);
  const aiDown = useAiDown(error !== null && !quota && error === aiFailure);
  /**
   * Where the free wall stands: under the meter when the mount raised it, under
   * the button when a press did.
   *
   * A student arriving at 3 of 3 has pressed nothing, and the press's place —
   * below the notes box — is below the fold at 390×844, under the tab bar, with
   * an empty box above it asking for the paste it will refuse. A press that
   * raises the wall raises it where it was pressed (Generate always does: it
   * clears the screen first). Only the arrival puts it at the top.
   */
  const [wallAtTop, setWallAtTop] = useState(false);

  /**
   * Put a sentence on the screen, and settle in the same act which box it goes
   * in — the red one for a failure, the amber one for a spent quota.
   *
   * The pair has to move together, and the reason is app/notes/page.tsx:228,
   * which is where this writer was worked out: nineteen places on this screen
   * write the sentence and two write the quota, so an offer raised by one
   * sentence outlived it and attached itself to the next. That was survivable
   * while both halves shared one red box — a stale `quota` only ever added
   * buttons under some other failure. It stops being survivable now the two
   * render as different boxes: a stale `quota` would paint "That photo is too
   * large" amber and announce a refusal upgrading cannot lift as an offer.
   *
   * So there is one way to write into either box, it takes both halves, and
   * the second defaults to "not a quota". A refusal that can be paid to go
   * away has to say so at the call site.
   *
   * Named `setError` rather than something new, and the raw `useState` setter
   * renamed to `setErrorText` instead. Nineteen call sites keep their words,
   * and — the reason that matters — half a dozen source scanners in tests/
   * find this screen's writes by looking for `setError(`. A rename would have
   * left every one of them looking at a page with no writes in it and passing.
   */
  function setError(message: string | null, kind: "free" | null = null) {
    setErrorText(message);
    setQuota(kind);
  }

  /**
   * This month's packs against the allowance, or null when there is nothing
   * honest to draw: signed out, unlimited, or a count that didn't come back.
   */
  const [usage, setUsage] = useState<Allowance | null>(null);
  /** What the profile row says the plan is, held for the same read the meter
   *  is drawn from. Null means nobody has answered yet, which is not "free" —
   *  see components/LastFreePack. */
  const [plan, setPlan] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);
  /**
   * The pack this tab saved in the last half hour, when the screen was opened
   * again on an empty form: a reload of the finished pack, or Back out of its
   * first study session. Drawn as one row above the form that names it and
   * links to it, because an empty notes box there read as "your pack is gone".
   *
   * Read at first render, like the notes carried from /try above and for the
   * same reason: set from the account read instead, the empty form painted
   * first and the row was then inserted above it, moving the heading, the
   * notes box and Generate down by 130 px (206 px in Sinhala at 320 px) under
   * whoever had already reached for them. The marker is in the tab and the
   * session's account is on the device, so nothing here waits on the network;
   * the account read below then confirms the row or takes it down. Safe at
   * first render because this subtree has no server HTML to disagree with.
   * See lib/last-saved-pack.ts.
   */
  const [lastSaved, setLastSaved] = useState<LastSavedPack | null>(() =>
    lastSavedAtFirstPaint({
      // The same answer the arrival below gives: a pack still streaming in
      // another tab is not one this tab holds.
      unsavedHeld: (uid) => restorableUnsavedPack({
        pack: readUnsavedPack(uid), streaming: false, onScreen: false, now: Date.now(),
      }) !== null,
    }),
  );
  const [retrying, setRetrying] = useState(false);
  const [userId, setUserId] = useState<string | null>(null);
  /**
   * Whether this account owns any pack at all, the sample included — which is
   * what decides both ready-made offers, the one under the tabs and the one in
   * the carry-lost notice. Its own read, not the
   * meter's: `usage` counts this month, and a student who made a pack in
   * August has nothing on it in September. Null until that read answers, and
   * null draws nothing.
   */
  const [ownsPack, setOwnsPack] = useState<boolean | null>(null);
  /**
   * The plan the student has just paid for from this screen, for the one line
   * that stands where the wall was. Null when there is nothing to say — or no
   * name this app can print for the plan (`paidPlanName`).
   */
  const [nowPaid, setNowPaid] = useState<"pro" | "max" | null>(null);
  /**
   * The fresh page after a checkout opened on this screen, which has no
   * "before" plan to compare. Set by the mount when it takes this student's
   * checkout draft (lib/checkout-draft.ts), a blank one included.
   */
  const backFromCheckout = useRef(false);
  /**
   * The last plan the refresh reported, for the mount's read to defer to when
   * it answers later (`afterMountRead`).
   */
  const planHeard = useRef<string | null>(null);
  /**
   * The plan read changed. When it went from free to paid, the refusal that
   * sold it comes down with it: the amber box, the buy button under it, and a
   * meter counting free packs the account no longer has. See
   * lib/paid-return.ts for what that screen looked like before.
   */
  function onPlanChange(next: string) {
    planHeard.current = next;
    if (justPaid(plan, next)) {
      if (quota === "free") setError(null);
      setUsage(null);
      setNowPaid(paidPlanName(next));
    }
    setPlan(next);
  }
  // Someone who paid in the tab this screen's own upgrade line opened comes
  // back to this one, mid-paste, with the line still under the meter.
  //
  // Measured against "free" until the mount's read answers, as the shell's
  // own refresh is (app/loading-wrapper.tsx). The hook counts any answer that
  // differs from the plan it was given as the plan moving. Given null, the
  // first answer on a tab back from the checkout, a "free" read before the
  // webhook landed, counted as moved. That cleared the upgrade mark and
  // stopped this screen's reads, and this screen never saw the "pro" that
  // came a few seconds later.
  usePlanRefresh(userId, plan ?? "free", onPlanChange);
  /**
   * A checkout link pressed on this screen keeps what the student typed, for
   * the fresh page that may be what comes back. Under their account and in
   * this tab (lib/checkout-draft.ts), never in the device's pending-notes
   * store that /try reads. Capture, so it is written before the link's own
   * handler sends the tab away.
   */
  useEffect(() => {
    if (!userId) return;
    const id = userId;
    function stashAtCheckout(e: MouseEvent) {
      const target = e.target;
      if (!(target instanceof Element)) return;
      const draft = checkoutStash(target.closest("a")?.getAttribute("href"), carryScreen.current);
      if (draft !== null) saveCheckoutDraft(id, draft);
    }
    document.addEventListener("click", stashAtCheckout, true);
    return () => document.removeEventListener("click", stashAtCheckout, true);
  }, [userId]);
  // For the checkout URL under a quota refusal — see components/UpgradePrompt.
  const [userEmail, setUserEmail] = useState<string | null>(null);
  /**
   * When this account was made, which is the only question
   * components/PendingPackBanner.tsx asks before offering a stranger's pack to
   * whoever is signed in. Null until the auth read answers, and null reads as
   * "don't offer" — see `notThisAccounts` in lib/pending-pack.ts.
   */
  const [accountCreated, setAccountCreated] = useState<string | null>(null);
  const [packId, setPackId] = useState<number | null>(null);
  /**
   * The exam this pack is being built for.
   *
   * Two ways in, one row. Onboarding asks the question before there is a pack
   * to attach an answer to and leaves it in this browser (lib/exam-intent.ts);
   * this is the first screen where `exam_dates`' (user_id, pack_id) key can
   * actually be filled in, so the carried answer lands here — and the same
   * field is on screen for whoever skipped the question or has changed their
   * mind since. Until this, the only place in the app to set a date was below
   * the study guide, the concepts and the flashcards on the pack page.
   */
  const [examInput, setExamInput] = useState("");
  const [examSaved, setExamSaved] = useState(false);
  const [examFailed, setExamFailed] = useState(false);
  /** One automatic attempt at the carried answer, not one per render. */
  const carriedExam = useRef(false);
  const [title, setTitle] = useState("");
  const [studyGuide, setStudyGuide] = useState<StudyStep[]>([]);
  const [keyConcepts, setKeyConcepts] = useState<KeyConcept[]>([]);
  const [flashcards, setFlashcards] = useState<Flashcard[]>([]);
  /**
   * The moment this page has the best claim on, and until now spent.
   *
   * A pack that just finished building is the highest intent a new account
   * reaches all session: the thing they came for is on screen, it worked, and
   * the number under it is the free plan's ceiling. What the banner said about
   * that was nothing, so the one honest upsell this product has — the same
   * notes, more cards — was never made at the only moment it is obviously true.
   *
   * The same boolean drives the sentence and the event, so `upgrade_shown`
   * counts screens that showed a price rather than mounts that might have.
   * It cannot double up with the meter's own nudge below: `LastFreePack`
   * renders under `!hasContent`, and this renders under a saved pack, which is
   * content — the two are the compose view and the results view of one page
   * and are never on screen together.
   */
  const offersUpgrade = saved && packId !== null && !streaming && plan === "free";
  /**
   * That the pack on screen is the one a new free account gets at Pro's size —
   * `isFirstFreePack` in lib/rate-limit.ts, which is the only way a free pack
   * comes out over the free ceiling.
   *
   * It is the first screen of first success, and what it used to say there was
   * that the next pack makes 60% fewer cards. True, and the wrong screen for
   * it: the student has not yet studied a single card, so it is the app's
   * answer to "is this worth coming back to" given before there is any
   * evidence. The sentence moves one pack later — see the banner below.
   *
   * `firstEverPack` and not `flashcards.length > PLAN_CARDS.free`. That read
   * the model's opinion of the source material as a fact about the account:
   * the reverse-trial pack is built at Pro's *ceiling*, not to it, so a real
   * first pack written from half a page of notes comes out under the free
   * limit — and got the price instead of the sentence, on the first screen
   * that ever worked for them, while also landing in the `upgrade_shown`
   * denominator as an offer nobody was made.
   */
  const firstFreePack = offersUpgrade && firstEverPack;
  /**
   * Whether the offer may say this deck was cut short — see
   * lib/upload-offer-truth.ts. `runIsTopic` and not `builtFromTopic`: the same
   * fact, readable while the screen renders.
   */
  const claimsCut = claimsCutCards({ studyable: flashcards.filter(isStudyable).length, fromTopic: runIsTopic });
  // Only where a price is actually drawn. The event's whole contract is that it
  // counts screens that showed one, and the first pack now shows none — left
  // as it was, it would report an offer to twenty-five students who were never
  // made one, which is the denominator every read of this funnel divides by.
  useFunnelOnce("upgrade_shown", offersUpgrade && !firstFreePack, {
    userId: userId ?? undefined,
    email: userEmail ?? undefined,
    refusalCode: SURFACE,
  });
  // The screen a new account is sent to for its first pack, and until a pack
  // existed it wrote nothing: an account that arrived and left read the same
  // as one that never came. Gated on the account id, which the session read
  // below fills a round trip after mount, so the row is tied to the account.
  useFunnelOnce("page_view", userId !== null, {
    locale,
    userId: userId ?? undefined,
    refusalCode: "app_upload",
  });
  /**
   * What the form will actually charge on the first payment, or null when no
   * discount is running. Same call and same fallback as
   * components/UpgradePrompt, deliberately: the button below and the trust
   * block under it both ask `firstPaymentOf`, so the two cannot disagree about
   * whether a first payment is being stated — and a locale whose price label
   * holds no numeral to rewrite gets `null` from both ends and they fall back
   * together.
   */
  const firstPayment = firstPaymentOf("pro", t(PRICE_KEY.pro));
  const [editingStep, setEditingStep] = useState<number | null>(null);
  const [editingConcept, setEditingConcept] = useState<number | null>(null);
  const [editingCard, setEditingCard] = useState<number | null>(null);
  // "New pack" has asked once and is waiting to be told again. See the button.
  const [confirmNew, setConfirmNew] = useState(false);
  /**
   * The generation itself stopped, as opposed to finishing and failing to save.
   *
   * One red panel has always covered both, because both end with a pack on
   * screen and no row behind it, and it was written for the second one: "This
   * pack isn't saved yet", "It generated fine but didn't save", and a Retry
   * save button. A stream that died at card twenty is none of those things. It
   * did not generate fine, and the thing the student wants is not a second
   * attempt at the save.
   *
   * It is also the only route back to Generate. Once cards are on screen
   * `hasContent` hides the whole input view, so the pasted notes — or the
   * extraction that took a minute of a phone's upstream to produce — are
   * reachable by exactly one control, "New pack", which clears them. A
   * generation that failed halfway left no way to ask for the other half
   * except to type the lecture in again.
   */
  const [genFailed, setGenFailed] = useState(false);
  // "Try again" has asked once, for the same reason "New pack" does: the press
  // replaces a pack that is on screen and in no database.
  const [confirmRegen, setConfirmRegen] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);
  /**
   * The stamp of the last write the database confirmed, and what is on screen
   * right now. Refs rather than state: neither should cause a render, and the
   * flush on the way out has to send what is on screen when it runs rather than
   * what was on screen when it was registered.
   */
  const written = useRef<string | null>(null);
  const draft = useRef<EditDraft<PackUpdate>>({
    target: null,
    owner: null,
    payload: packUpdate("", [], [], []),
    streaming: false,
  });
  /**
   * Which generation this screen is showing. Bumped by each run as it starts
   * and by "+ New pack", so a run that is no longer the newest can tell it has
   * been walked away from: it stops painting, and the pack it saves goes to the
   * library without its id being handed to a screen that has moved on. See
   * lib/upload-autosave.ts for what an abandoned run used to do to its row.
   */
  const runSeq = useRef(0);
  /**
   * The pack on this screen that the library does not have: one still
   * streaming in, one that stopped partway, one whose save failed. Null once
   * it has a row, and for the length of an insert — a pack that is being saved
   * is not written back to the device behind the insert's back, which is how a
   * reload a moment later would offer a second copy of a pack that landed.
   * See lib/unsaved-pack.ts.
   */
  const unsaved = useRef<HeldPack | null>(null);
  /** When the streaming pack was last written, so a card is one write at most. */
  const unsavedWrittenAt = useRef<number | null>(null);
  /**
   * The run whose stream is open in this tab, or null. While it is, every
   * write of the pack carries the time (`writtenAt`), which is what tells a
   * second /upload tab that the pack is arriving and has not stopped. Null
   * again when the run ends, however it ends, and when the page is going away:
   * the writes after that carry no time, and the pack is the next tab's.
   */
  const liveRun = useRef<number | null>(null);
  /** Stops this tab looking again at a pack another tab is writing. */
  const stopWaiting = useRef<(() => void) | null>(null);

  /**
   * The first card of a run brings the cards on screen — on a phone they sit
   * two screens below the button that started them. lib/reveal-cards.ts has
   * when; `cardsAsked` is the once: set at the first card, whatever the answer,
   * and cleared only by the next run. `movedByHand` is whether the student has
   * taken the page themselves since this run began.
   */
  const cardsRef = useRef<HTMLElement>(null);
  const cardsAsked = useRef(false);
  const movedByHand = useRef(false);
  useEffect(() => {
    if (!streaming) return;
    const moved = () => { movedByHand.current = true; };
    for (const kind of MOVED_BY_HAND) window.addEventListener(kind, moved, { passive: true });
    return () => { for (const kind of MOVED_BY_HAND) window.removeEventListener(kind, moved); };
  }, [streaming]);
  useEffect(() => {
    if (!streaming || flashcards.length === 0 || cardsAsked.current) return;
    cardsAsked.current = true;
    const section = cardsRef.current;
    if (!section) return;
    const top = section.getBoundingClientRect().top;
    if (!revealsCards({ movedByHand: movedByHand.current, top, viewport: window.innerHeight })) return;
    section.scrollIntoView({ behavior: scrollBehavior(), block: "start" });
  }, [streaming, flashcards.length]);

  // The mount below runs once and answers later, after an auth read and a
  // count; the sentence it may put up is in whatever language is chosen by
  // then, not the one of the first render. Same mirror as voice-tutor's.
  const tRef = useRef(t);
  useEffect(() => { tRef.current = t; }, [t]);
  useEffect(() => {
    // The form this arrival started on. Read when the subject is taken, which
    // waits on the auth read below: a student who changed it in the meantime
    // (another tab, notes typed in) is not pulled into topic mode, and nothing
    // starts on their behalf. The sample prefill further down is part of the
    // arrival, not a move, so it writes here too.
    const arrival: CarryScreen = { ...carryScreen.current };
    // The subject typed at onboarding, taken only on the arrival that says it
    // is there. Taken before the allowance read, so the student sees their
    // subject in the box while the page works out whether it can start, and
    // taken as it is read, so the second run StrictMode gives this effect in
    // development, a reload and the back button all find nothing.
    //
    // On screen the moment it is taken: topic mode open, the subject in the
    // box, and remembered as it arrived for the automatic turn below to check
    // the screen against. A student who moved first keeps their screen, and
    // the subject waits in the topic box behind "No notes?" unless they have
    // typed something there. Without an account (`getUser()` named nobody or
    // threw) it is taken for the session this browser holds, which is the
    // account runGenerate would send as, and held, never started, because
    // nothing here has read the month's count or the plan.
    // See lib/pending-topic.ts.
    const carry = carryFromArrival({
      arrival: topicArrival.current ? arrival : null,
      getSession: () => supabase.auth.getSession(),
      screen: () => carryScreen.current,
      show: (subject) => {
        topicCarried.current = subject;
        setMode("text");
        setTopic(subject);
        setTopicOpen(true);
      },
      keep: (subject) => setTopic((typed) => typed || subject),
      hold: () => setTopicCarry("hold"),
      // Only a cache: the generate path re-resolves the session for itself
      // before it writes anything (see the note further down about getSession
      // over getUser), so losing this costs nothing but a line in the log,
      // except to a student arriving with a subject the mount never got as far
      // as taking. `lookupFailed` holds that one on screen rather than leaving
      // it in the store.
      failed: (e) => console.error("[upload] session lookup failed:", e),
    });
    // The pack on screen when the account read comes back, for the restore
    // below — named out here because `draft` in there is the checkout's.
    const packOnScreen = () => draft.current;
    sharedGetUser(supabase).then(async ({ data }) => {
      const uid = data.user?.id ?? null;
      setUserId(uid);
      setUserEmail(data.user?.email ?? null);
      setAccountCreated(data.user?.created_at ?? null);
      const carriedTopic = carry.forUser(uid);
      // The row drawn at first paint was for the session this browser holds.
      // It stays only if this answer names the same account.
      setLastSaved((shown) => lastSavedForAccount(shown, uid));
      if (!uid) return;
      // What this student had typed when they left for a checkout from this
      // screen, back in the box it came out of. Only into a box that is still
      // empty: the student may have started typing while the account was read.
      const draft = takeCheckoutDraft(uid);
      if (draft !== null) {
        backFromCheckout.current = true;
        if (draft.box === "topic" && draft.text) {
          setTopic((typed) => typed || draft.text);
          setTopicOpen(true);
        } else if (draft.text) {
          setNotes((typed) => typed || draft.text);
        }
      }
      // What they left in this form the last time, if nothing newer filled it:
      // notes carried from /try, a subject from onboarding and a checkout draft
      // all win, and so does anything typed while the account was read. Never
      // the sample notes — lib/upload-draft.ts doesn't keep them.
      const left = restorableDraft({
        draft: readUploadDraft(uid),
        carriedFromTry: carriedFromTry.current,
        // Whether onboarding's subject landed on this screen — not the
        // ?draft=topic mark: a reload of that address finds the stash already
        // taken, and what they typed after it is this draft.
        topicArrival: carriedTopic !== null,
        fromCheckout: draft !== null,
        notesNow: carryScreen.current.notes,
        topicNow: carryScreen.current.topic,
      });
      if (left !== null) {
        if (left.notes) setNotes((typed) => typed || left.notes);
        if (left.topic) setTopic((typed) => typed || left.topic);
        if (left.topicOpen && left.topic) setTopicOpen(true);
        setRestoredForm({ notes: left.notes, topic: left.topic });
      }
      // A pack this account was shown here and never got into its library: the
      // screen was left while it streamed, or its save failed and the page was
      // reloaded. Back in the panel a stopped stream already ends in, whose
      // button saves it. Not over a pack that is on screen or arriving by now,
      // and ahead of a subject onboarding sent to be started: that start used
      // to delete this pack, so the subject waits in its box instead (the
      // settle below). See lib/unsaved-pack.ts.
      const restorable = () => {
        const { payload: shown, streaming: arriving } = packOnScreen();
        return restorableUnsavedPack({
          pack: readUnsavedPack(uid),
          streaming: arriving,
          onScreen: shown.study_guide.length > 0 || shown.key_concepts.length > 0 || shown.flashcards.length > 0,
          now: Date.now(),
        });
      };
      const lost = restorable();
      const putBack = (pack: UnsavedPack, row: SavedPackRow | null) => {
        // The copy when the library has no row for it; the row's own content
        // when it has (lib/unsaved-pack.ts: `savedPackOnArrival`).
        const arriving = savedPackOnArrival(pack, row);
        const shownTitle = arriving.title || tRef.current("upload.untitledPack");
        builtFromTopic.current = pack.fromTopic;
        setRunIsTopic(pack.fromTopic);
        setTitle(shownTitle);
        setStudyGuide(arriving.steps);
        setKeyConcepts(arriving.concepts);
        setFlashcards(arriving.cards);
        setGenFailed(!pack.complete);
        if (arriving.savedAs === null) {
          unsaved.current = { uid, pack };
          setSaved(false);
          setPackId(null);
          return;
        }
        // A finished pack, and not one made here just now: it is shown and not
        // announced (lib/pack-ready-focus.ts).
        packPutBack.current = true;
        // The insert this copy was waiting on landed. It is that row on
        // screen, saved, as the library holds it now — and stamped as written,
        // so opening this page sends nothing. The copy can be a day old and
        // the row edited on its own page since: with the copy on screen and no
        // stamp, the autosave wrote it over those edits with no press at all.
        written.current = stamp(packUpdate(shownTitle, arriving.steps, arriving.concepts, arriving.cards));
        clearUnsavedPack(uid);
        writeLastSavedPack(uid, arriving.savedAs, shownTitle);
        trackFirstPack(uid);
        setPackId(arriving.savedAs);
        setOwnsPack(true);
        setSaved(true);
        clearCheckoutDraft(uid);
        draftSpent.current = true;
        clearUploadDraft(uid);
      };
      // No pack to put back and none on screen: the pack this tab saved a
      // moment ago, if there is one, named above the empty form with the two
      // ways into it. Almost always it is on screen already, drawn at first
      // render from the same marker, and this sets what is there; it is set
      // either way, so a row the first render drew and this account's arrival
      // does not offer — a pack put back, one streaming in — comes down. The
      // library is then asked for that row — not awaited,
      // the row is drawn from the device first — so a pack deleted on its own
      // page is not called saved, and one renamed there is shown as it is
      // named now. A row dismissed or replaced by a new run while that read
      // was out stays gone.
      const arrived = packOnScreen();
      const justSaved = lastSavedRowOnArrival({
        marker: readLastSavedPack(uid),
        unsavedHeld: lost !== null,
        streaming: arrived.streaming,
        onScreen: arrived.payload.study_guide.length > 0 || arrived.payload.key_concepts.length > 0 || arrived.payload.flashcards.length > 0,
      });
      setLastSaved(justSaved);
      if (justSaved !== null) {
        void supabase.from("packs").select("id, title").eq("id", justSaved.packId).eq("user_id", uid).maybeSingle()
          .then(({ data, error }) => {
            const now = lastSavedAfterLookup(justSaved, error ? undefined : data);
            // Only this pack's marker and this pack's row: a run that started
            // and saved while the read was out has written its own.
            if (now === null && readLastSavedPack(uid)?.packId === justSaved.packId) clearLastSavedPack(uid);
            setLastSaved((shown) => (shown === null || shown.packId !== justSaved.packId ? shown : now));
          }, () => {});
      }
      if (lost !== null) topicBehindPack.current = carriedTopic;
      const sent = savedLookupFor(uid, lost);
      if (lost !== null && sent === null) putBack(lost, null);
      // A copy whose insert went out and was never answered here: a reply that
      // was lost, or a page reloaded while the write was in the air. The
      // library is asked before "isn't saved yet" is said about a pack that
      // may be in it — for the row itself, not only its id, because the row is
      // what goes on screen. Not awaited — the reads below do not wait on it —
      // and decided again when it answers, on what is on the screen by then.
      //
      // A pack another tab is writing this second is neither: half of it is
      // not "stopped partway" while its stream is open over there, and the
      // whole of it is not "isn't saved yet" while its insert is in the air.
      // This tab keeps its form and looks again (`waitForOtherTab`).
      const inTheAir = (pack: UnsavedPack, row: SavedPackRow | null) =>
        row === null && unsavedPackFresh(pack, Date.now());
      const waitForOtherTab = () => {
        if (stopWaiting.current !== null) return;
        let asking = false;
        const stop = () => {
          window.clearInterval(id);
          document.removeEventListener("visibilitychange", look);
          if (stopWaiting.current === stop) stopWaiting.current = null;
        };
        const offer = (pack: UnsavedPack, row: SavedPackRow | null) => {
          stop();
          putBack(pack, row);
        };
        const look = () => {
          const { payload: shown, streaming: arriving } = packOnScreen();
          const held = readUnsavedPack(uid);
          // Saved or discarded over there, or this tab has a pack of its own
          // by now: nothing left to wait for.
          if (held === null || arriving || shown.study_guide.length > 0 || shown.key_concepts.length > 0 || shown.flashcards.length > 0) {
            stop();
            return;
          }
          const still = restorable();
          if (still === null || asking) return;
          const sentNow = savedLookupFor(uid, still);
          if (sentNow === null) {
            offer(still, null);
            return;
          }
          asking = true;
          void findSavedPackRow(supabase, sentNow).then((row) => {
            asking = false;
            if (stopWaiting.current !== stop) return;
            const now = restorable();
            if (now !== null && !inTheAir(now, row)) offer(now, row);
          });
        };
        const id = window.setInterval(look, UNSAVED_PACK_RECHECK_MS);
        document.addEventListener("visibilitychange", look);
        stopWaiting.current = stop;
      };
      if (sent !== null) {
        void findSavedPackRow(supabase, sent).then((row) => {
          const still = restorable();
          if (still !== null && inTheAir(still, row)) waitForOtherTab();
          else if (still !== null) putBack(still, row);
        });
      }
      if (lost === null && unsavedPackFresh(readUnsavedPack(uid), Date.now())) waitForOtherTab();
      // Beside the allowance read rather than after it: that one returns early
      // on an error, and this answer does not depend on it.
      void ownsAnyPack(supabase, uid).then(setOwnsPack);
      // What the student has left, before they paste a lecture in rather than
      // after. The cap used to be introduced by the refusal — three packs of
      // work done, and the app's first word about the limit is a price.
      //
      // No meter rather than a wrong one: an unknown plan, an unlimited one and
      // a count that didn't come back all arrive as a null allowance, and all
      // three mean draw nothing. See lib/usage-month.ts.
      //
      // Through `settleCarriedTopic`, which is the readiness a carried subject
      // waits for — the account, its plan and this month's count, all
      // answered — decided on every way out of this read, the throw included.
      // Without a carried subject it is the read and nothing else.
      const { allowance, plan: userPlan, error } = await settleCarriedTopic(
        readAllowance(supabase, uid, "generate", PLAN_PACK_QUOTA),
        carriedTopic,
        // Held, never started, beside a pack this visit put back.
        (carry) => setTopicCarry(carryBesideHeldPack(carry, lost !== null)),
      );
      if (error) {
        console.error("[upload] couldn't read this month's usage:", error);
        return;
      }
      // Unless the plan refresh has answered since this read went out: its
      // answer is the later one, and it won't be given twice.
      const now = afterMountRead({ plan: userPlan, allowance }, planHeard.current);
      setUsage(now.allowance);
      setPlan(now.plan);
      if (backFromCheckout.current && isPaid(now.plan)) setNowPaid(paidPlanName(now.plan));
      // Already at the cap: the wall is the first thing on the screen, not the
      // answer to a Generate press after a lecture was pasted or a photo read
      // for a pack the server was always going to refuse. The same sentence in
      // the same box the press raises — and the press still checks for itself.
      // Not on the page back from a checkout, which may have been paid.
      const capped = arrivalWall(now.plan, now.allowance, backFromCheckout.current);
      if (capped !== null) {
        setError(tRef.current("upload.errQuotaFree", { quota: capped }), "free");
        setWallAtTop(true);
      }
    }).catch(carry.lookupFailed);
  }, []);


  // The form, kept on the device as it is typed (lib/upload-draft.ts): half a
  // second after the last keystroke, and at once when the page is hidden or
  // left — a phone can drop a backgrounded tab without another event, and a
  // move to the dashboard unmounts this screen. Only once the account is known,
  // since the draft is theirs; and not once it has become a pack.
  const draftNow = useRef({ uid: userId, notes, topic, topicOpen });
  useEffect(() => {
    draftNow.current = { uid: userId, notes, topic, topicOpen };
    if (!userId) return;
    const id = window.setTimeout(() => {
      if (!draftSpent.current) saveUploadDraft(userId, { notes, topic, topicOpen });
    }, 500);
    return () => window.clearTimeout(id);
  }, [userId, notes, topic, topicOpen]);
  useEffect(() => {
    const flush = () => {
      const now = draftNow.current;
      if (now.uid && !draftSpent.current) saveUploadDraft(now.uid, now);
    };
    const onHide = () => { if (document.visibilityState === "hidden") flush(); };
    window.addEventListener("pagehide", flush);
    document.addEventListener("visibilitychange", onHide);
    return () => {
      window.removeEventListener("pagehide", flush);
      document.removeEventListener("visibilitychange", onHide);
      flush();
    };
  }, []);

  // The pack on screen that has no row, kept on the device the same way
  // (lib/unsaved-pack.ts). While it streams the run writes it as items arrive;
  // from then on this follows the screen, so a card rewritten before the save
  // comes back as rewritten. `complete` is which panel it returns to: a pack
  // that only failed to save, or one that stopped partway.
  useEffect(() => {
    const held = unsaved.current;
    if (!held || streaming || saved) return;
    if (studyGuide.length === 0 && keyConcepts.length === 0 && flashcards.length === 0) return;
    held.pack = {
      ...held.pack, title, steps: studyGuide, concepts: keyConcepts, cards: flashcards, complete: !genFailed,
    };
    const id = window.setTimeout(() => keepHeld(unsaved, null), 500);
    return () => window.clearTimeout(id);
  }, [streaming, saved, genFailed, title, studyGuide, keyConcepts, flashcards]);
  // Leaving ends the stream, so the write on the way out carries no time and
  // the page that opens next — a reload, the other tab — is offered the pack
  // at once. Hidden is not leaving: a stream goes on in a background tab, and
  // behind another tab is exactly when a second /upload is open to read this.
  useEffect(() => {
    const flush = () => {
      liveRun.current = null;
      keepHeld(unsaved, null);
    };
    const onHide = () => {
      if (document.visibilityState === "hidden") keepHeld(unsaved, liveRun.current === null ? null : Date.now());
    };
    window.addEventListener("pagehide", flush);
    document.addEventListener("visibilitychange", onHide);
    return () => {
      window.removeEventListener("pagehide", flush);
      document.removeEventListener("visibilitychange", onHide);
      stopWaiting.current?.();
      flush();
    };
  }, []);

  /**
   * Validate a drop/browse selection before it becomes state. The answer is
   * whether the file tab now holds it: not for a selection that was refused,
   * superseded by a later pick, or read into the notes box.
   *
   * `shown` is how a caller that is not the file tab gets it opened, and it is
   * called once, at the first moment the tab has something to say about the
   * selection: the count of photos about to be redrawn, or the file taken.
   * Never for a selection that was turned away before either.
   */
  async function acceptFiles(list: FileList | null, shown?: () => void): Promise<boolean> {
    const picked = Array.from(list ?? []);
    const seq = ++pickSeq.current;
    // A .txt or .md is already the notes: read here and put in the box, with
    // no route and no extraction (lib/upload-file-kind.ts `isTextNotes`). A
    // bounded read, since a file is not a paste: anything past the box's
    // ceiling meets the box's own "Use the first N characters" below it.
    const notesFile = textNotesIn(picked);
    if (notesFile) {
      // As bytes, not as the browser's own text of it: that reads UTF-8 only,
      // and a file saved by Korean Notepad, a Japanese or Chinese editor or an
      // old Windows program came back as a box of U+FFFD with Generate
      // enabled. What the bytes are is worked out in lib/notes-file-decode.ts;
      // when it cannot tell, the box is left as it was and the student is told
      // the file was not read.
      let decoded: ReturnType<typeof decodeNotesBytes>;
      try {
        decoded = decodeNotesBytes(new Uint8Array(await notesFile.slice(0, NOTES_FILE_READ_BYTES).arrayBuffer()), locale);
      } catch (err) {
        console.error("[upload] reading a notes file failed:", err);
        if (seq === pickSeq.current) setError(t("uploads.failed"));
        return false;
      }
      if (seq !== pickSeq.current) return false;
      if (!decoded.ok) {
        setError(t("uploads.failed"));
        return false;
      }
      const read = decoded.text.replace(/^\uFEFF/, "");
      clearForNewInput();
      setIgnored([]);
      setCutShortAt(null);
      if (read.trim()) {
        // Under what is there, as an extraction is, and over the sample notes.
        const box = notesRef.current;
        setReplacedNotes(box.trim() ? box : null);
        setNotes(box.trim() && sampleNotesLocale(box) === null ? `${box.trimEnd()}\n\n${read}` : read);
      }
      setMode("text");
      setTopicOpen(false);
      return false;
    }
    // Sorted in one place, and totally: every file the student picked comes
    // back either chosen or ignored-with-a-reason. See lib/picked-files.ts for
    // what the two halves of this used to do in silence.
    const sorted = sortPicked(picked, MAX_PHOTOS);
    if (sorted === null) return false;

    if (!sorted.ok) {
      setIgnored([]);
      // A file whose name says what it is gets the way from it to something
      // this screen reads (lib/unsupported-file-hint.ts), not the list alone.
      const hint = sorted.reason === "unsupported" ? unsupportedHintFor(picked) : null;
      setError(
        sorted.reason === "mixed" ? t("uploads.mixedTypes")
          : sorted.reason === "textWithFile" ? t("uploads.textAlone")
          : hint ? t(hint)
          : t("uploads.unsupported", { formats: imageFormats(locale) }),
      );
      return false;
    }
    const { chosen: picked0, ignored } = sorted;

    // Redrawn before anything measures it. Five photos of five pages off a
    // phone is twenty megabytes and the wire budget is about four, so this
    // screen's own multi-photo offer could not be taken up with photos — the
    // selection was refused whole, with a sentence about sending fewer that
    // would still have been true of two of them. At 1600px the same five come
    // to about two megabytes and all five go. See lib/photo-downscale.ts: it
    // hands back anything it cannot improve, so the refusal below still stands
    // for the selection that genuinely is too big.
    let chosen = picked0;
    const redrawn = uploadFileKind(chosen) === "photos";
    if (redrawn) {
      // Before the wait, not after it. Five photos off a phone are redrawn one
      // at a time, and "5 photos selected / Loading" is drawn on the file tab
      // alone: opened only once they were done, a drop on the notes box
      // changed nothing on the screen for the whole of the redraw, and left
      // the notes' own Generate button live under it.
      shown?.();
      setPreparing(chosen.length);
      try {
        chosen = await downscalePhotos(chosen);
      } finally {
        // Only the latest pick owns the spinner. Clearing it from a superseded
        // one would leave the zone claiming to be idle while it is not.
        if (seq === pickSeq.current) setPreparing(0);
      }
      if (seq !== pickSeq.current) return false;
      // The redraw is long enough to press Generate in. A pack begun since has
      // its own selection, and photos listed behind it would be what "New
      // pack" opened on.
      if (!pickerDrawn.current) return false;
    }

    // Checked here, not on submit: the point is that the student finds out
    // while they're still looking at the file picker, rather than after
    // watching a progress bar climb to a 413 they can't act on. And checked
    // against the redrawn bytes, because those are the ones that go: measuring
    // the picked file would refuse a 6 MB photo that leaves the canvas at 300 KB
    // and accept a 900 KB screenshot that leaves it at 5 MB — both halves of
    // the same bug. tests/photo-measured-before-upload.ts is that rule on
    // /solve, and this is the same one.
    const tooBig = overUploadLimit(chosen, locale);
    if (tooBig) {
      // Spelled out rather than handed over whole: all three sentences have a
      // {size} and a {limit} in them, and this is the line that has to fill
      // them. Passing the object means the next person to read any of them has
      // to open another file to find out whether it will.
      //
      // The one-photo sentence names the file, because it is the only one whose
      // fix is aimed at a particular file: five photos are on screen as a count
      // and a total, and "one of these is too big" would send the student back
      // to their camera roll to work out which.
      setIgnored([]);
      setError(tooBig.kind === "file"
        ? t("uploads.photoTooBig", { name: tooBig.name, size: tooBig.size, limit: tooBig.limit })
        : t(uploadFileKind(chosen) === "photos" ? "uploads.photosTooBig" : "uploads.tooBig",
          { size: tooBig.size, limit: tooBig.limit }));
      return false;
    }

    clearForNewInput();
    // A different file is a different answer: whatever the last one was missing
    // has nothing to say about this one.
    setCutShortAt(null);
    // What the screen is about to leave out, named. The zone below draws one
    // file name for a document, which is a true sentence about a selection the
    // student did not make when they dragged three decks in.
    setIgnored(ignored);
    setDocFiles(chosen);
    // Photos opened the tab before they were redrawn. Saying it again here
    // would pull back a student who has since gone to another tab.
    if (!redrawn) shown?.();
    return true;
  }

  /**
   * A file let go anywhere on the page is taken as if it had been let go on
   * the dashed box. That box is one label on one of three tabs; a lecture PDF
   * dragged from a folder onto the notes box was the browser's to handle, and
   * the browser's answer is to open the file in the tab, over the draft.
   *
   * Not while a pack is being written or a file is being read: the selection
   * under either is the one that run was asked about. And not over a pack that
   * is on the screen, where there is no dashed box to stand in for: the file
   * went into a picker nobody could see, to turn up with "New pack", and a
   * refused one left its error waiting there. The tab still stays on the app
   * each time, since lib/file-drop.ts answers every file drag.
   *
   * The file tab is opened by `acceptFiles`, for a selection it has not turned
   * away: at once for photos, which it has a count to show for while they are
   * redrawn, and with the file for everything else. Opened first, a .zip let
   * go on the notes box put an empty file tab over the draft to say it could
   * not be used.
   */
  const pickerDrawn = useRef(true);
  const pageDrop = useRef<(files: FileList) => void>(() => {});
  useEffect(() => {
    pageDrop.current = (files) => {
      if (!pickerDrawn.current || streaming || extracting || files.length === 0) return;
      // A .txt or .md goes into the notes box, and `acceptFiles` opens that tab.
      void acceptFiles(files, () => setMode("pdf"));
    };
  });
  useEffect(
    () => listenForFiles<FileList, File>(window, { onDrop: (files) => pageDrop.current(files) }),
    [],
  );

  // Same guard as the transcript button beside it: `extracting` disables this
  // one a render after the click, and the second press re-uploads every file
  // the first press is already sending.
  const extractFromFiles = useSingleFlight(runExtractFromFiles);

  /**
   * An extraction for a pack that can't be generated is refused before it
   * starts, with the wall it would have met at Generate. Reading a photo or a
   * deck is a model call of ours and a minute of a phone's upload; neither buys
   * anything at 3 of 3. True when it refused.
   */
  function refuseAtCap(): boolean {
    const capped = freeCapReached(plan, usage);
    if (capped === null) return false;
    // Already up (the arrival's, or an earlier press's): left where it stands.
    // Moved, the top one would take its height out from above the button just
    // pressed — 300px at 390 wide — and come back as a second `upgrade_shown`.
    if (quota === "free") return true;
    setError(t("upload.errQuotaFree", { quota: capped }), "free");
    setWallAtTop(false);
    return true;
  }

  /**
   * A new input clears what the last one was told — except the free wall,
   * which is about the month and not the input. At 3 of 3 a tap on "Photo or
   * file" is no step closer to a pack, and a wall that went on the tap and came
   * back on the next press read as the tab having got round it.
   */
  function clearForNewInput() {
    if (quota !== "free") setError(null);
  }

  function pressTab(key: InputMode) {
    const press = tabPress(mode, key, topicOpen);
    if (press === "focus") return bringIntoReach(notesBox.current);
    if (press === "closeTopic") {
      // The topic entry's own way back, and then the box, once it is drawn.
      notesBoxNext.current = true;
      setTopicOpen(false); clearForNewInput();
      return;
    }
    setMode(key); clearForNewInput();
  }

  // After a notes-tab press closed the topic entry: the box is drawn now.
  useEffect(() => {
    if (topicOpen || !notesBoxNext.current) return;
    notesBoxNext.current = false;
    bringIntoReach(notesBox.current);
  }, [topicOpen]);

  async function runExtractFromFiles() {
    if (docFiles.length === 0) return;
    // These files, already read, their text still in the box: the button is
    // disabled for the same answer, and this is the press that got past it.
    if (alreadyRead(readBatch, docFiles, notesRef.current)) return;
    if (refuseAtCap()) return;
    setExtracting(true);
    setError(null);
    setCutShortAt(null);
    setThinExtract(false);
    try {
      let r: ApiResult<ExtractedText>;
      if (readInBrowser(docFiles)) {
        // A PDF too big to put on the wire. Its text layer is read here instead
        // (lib/pdf-in-browser.ts), and the answer comes back in the route's own
        // shape, so everything below treats it exactly as it treats the route's
        // — the same refusal sentences, the same undo, the same cut-short notice.
        r = await readPdfInBrowser(docFiles[0]);
      } else {
        const formData = new FormData();
        for (const f of docFiles) formData.append("file", f);
        const authHdrs = await getAuthHeaders();
        const res = await fetchWithDeadline(routeFor(docFiles[0]), {
          method: "POST",
          signal: leaveSignal(),
          headers: authHdrs,
          body: formData,
          // The slow half of this request is the student's own upstream — a
          // 4.5 MB scan off a phone on a train — not the extraction at the far
          // end. Cutting that off is the exact case the deadline exists to
          // protect, so this tier is the long one.
        }, { ms: UPLOAD_DEADLINE_MS, message: t("common.timedOut") });
        r = await readApi<{ text: string; truncated?: boolean }>(res);
      }
      if (!r.ok) {
        const message = apiErrorMessage(r, t, "uploads.failed");
        if (isAiOutageCode(r.code)) setAiFailure(message);
        throw new UserFacingError(message);
      }
      // Before the write, because this is the write it is the undo for. Empty
      // is null rather than "": an undo that puts an empty box back is a button
      // that throws the extraction away, which is what Clear is for.
      //
      // Added under what is there rather than over it. Five photos is one
      // batch, and a chapter is often more: the second batch used to replace
      // the first, so the box only ever held the last five pages. And a photo
      // of the diagram belongs under the lecture it came from. Restore still
      // puts the box back as it was before this read. The sample notes are
      // ours, not the student's, and are replaced as before.
      setReplacedNotes(notesRef.current.trim() ? notesRef.current : null);
      if (notesRef.current.trim() && sampleNotesLocale(notesRef.current) === null) {
        setNotes(`${notesRef.current.trimEnd()}\n\n${r.data.text}`);
      } else {
        setNotes(r.data.text);
      }
      setReadBatch({ files: docFiles, text: r.data.text });
      setThinExtract(tooLittleMaterial(r.data.text));
      // The model stopped before the file did. Said here rather than swallowed:
      // the box below is about to fill with text that ends mid-sentence, and
      // nothing else on the screen would ever hint that pages are missing.
      if (r.data.truncated) setCutShortAt(cutShortTail(r.data.text));
      setMode("text");
      // The box just filled with their notes, so it is the box to show — a
      // topic left open would hide what the extraction wrote.
      setTopicOpen(false);
    } catch (err) {
      console.error("[upload] text extraction failed:", err);
      setError(userMessage(err, t("uploads.failed")));
    } finally {
      setExtracting(false);
    }
  }

  // Guarded like the generate button below: `extracting` is state, and a
  // second transcript fetch spends another of this route's rate-limited slots
  // to produce the notes the first one is already fetching.
  const extractFromYoutube = useSingleFlight(runExtractFromYoutube);

  async function runExtractFromYoutube() {
    if (!youtubeUrl.trim()) return;
    if (refuseAtCap()) return;
    setExtracting(true);
    setError(null);
    setThinExtract(false);
    // About to overwrite the notes, so whatever the last extraction was missing
    // is about to stop being in the box this warns about.
    setCutShortAt(null);
    try {
      const res = await fetchWithDeadline("/api/extract-youtube", {
        method: "POST",
        signal: leaveSignal(),
        headers: { "Content-Type": "application/json", ...(await getAuthHeaders()) },
        body: JSON.stringify({ url: youtubeUrl, language: locale }),
      }, { ms: AI_REQUEST_DEADLINE_MS, message: t("common.timedOut") });
      const r = await readApi<{ text: string }>(res);
      if (!r.ok) {
        const message = apiErrorMessage(r, t, "upload.errTranscript");
        if (isAiOutageCode(r.code)) setAiFailure(message);
        throw new UserFacingError(message);
      }
      setReplacedNotes(notesRef.current.trim() ? notesRef.current : null);
      setNotes(r.data.text);
      setThinExtract(tooLittleMaterial(r.data.text));
      setMode("text");
      setTopicOpen(false);
    } catch (err) {
      console.error("[upload] youtube transcript failed:", err);
      setError(userMessage(err, t("upload.errTranscript")));
    } finally {
      setExtracting(false);
    }
  }

  /**
   * Guarded, because this one's window is wide: the quota check below awaits a
   * session read, a plan read and a count query before `streaming` disables
   * the button, and nothing on screen changes in the meantime. See
   * lib/single-flight.ts.
   */
  const handleGenerate = useSingleFlight(runGenerate);

  // The subject carried in from onboarding, started once — or held, with
  // Generate focused, when starting it would be a guess (see `topicCarry`).
  // Also held when a refusal is already on the screen: whatever that says,
  // the student should read it before anything spends their month.
  //
  // And neither when the student has moved while the reads were out. Those can
  // take seconds, with the subject on screen and editable the whole time; a
  // switch to another tab, "I have notes after all" or an edit to the subject
  // is a newer answer than the arrival, so the turn is spent doing nothing and
  // what they are doing is left alone (`carryOnFire`, lib/pending-topic.ts).
  //
  // Through `handleGenerate` and nothing else, so it is the same run a press
  // makes: the same session read, the same quota check against this month's
  // count, the same refusal UI when the route says no. Declared after
  // `useSingleFlight` above on purpose — effects run in the order they are
  // declared, and that one is what points `handleGenerate` at the render
  // where topic mode is open with the subject in it.
  useEffect(() => {
    if (topicCarry === "none" || topicStarted.current) return;
    topicStarted.current = true;
    const turn = carryOnFire({
      carry: topicCarry,
      refused: !!error,
      mode,
      topicOpen,
      topic,
      carried: topicCarried.current,
    });
    if (turn === "start") void handleGenerate();
    else if (turn === "focus") topicGenerateButton.current?.focus();
  }, [topicCarry, error, handleGenerate, mode, topicOpen, topic]);

  // A subject carried from /try's topic box gets the half of that turn that is
  // safe to take for somebody who has pressed nothing: focus on Generate, once,
  // on arrival. There is no start in this effect and no way to reach one from
  // it — `tryTopicCarried` is not `topicCarry` (see where it is read).
  useEffect(() => {
    if (tryTopicCarried !== null) topicGenerateButton.current?.focus();
  }, [tryTopicCarried]);

  // The offer under a short paste ("Make a pack on “cell respiration”
  // instead"), started once topic mode is open with the text in it. Declared
  // after `useSingleFlight` for the reason above: that is what points
  // `handleGenerate` at this render. The press is the student's; this only
  // waits one render for the form to hold what they pressed.
  useEffect(() => {
    if (!topicOfferStart.current || !topicOpen || !topic) return;
    topicOfferStart.current = false;
    void handleGenerate();
  }, [topicOpen, topic, handleGenerate]);

  async function runGenerate() {
    // Any run is the start a carried subject was waiting for. The subject is
    // in the box before the mount's reads answer, so a student can press
    // Generate first — and that press, not a second automatic one after it,
    // is their pack.
    topicStarted.current = true;
    // Which of the two this run sends, read once: the form can change under a
    // half-minute stream, and the save at the end has to agree with the body
    // that was posted.
    const fromTopic = topicOpen;
    if (fromTopic) {
      if (!topicFits(topic)) {
        setError(t("errors.topicLength", { min: TOPIC_MIN_CHARS, max: TOPIC_MAX_CHARS }));
        return;
      }
    } else if (!notes.trim()) { setError(t("upload.errNoContent")); return; }
    // Said at the press when the browser already knows there is no network.
    // The reads below would each wait out their own failure first, and the
    // sentence at the end of that named nothing. Before anything is cleared,
    // so the notes and whatever else is on the form stay as they are.
    if (pressedOffline()) { setError(t("errors.offline")); return; }
    setError(null);
    setNowPaid(null);
    setWallAtTop(false);

    // The press is answered here, ahead of the first await: both Generate
    // buttons go quiet and the stream's first line is on screen while the
    // reads are out. Cleared in the `finally`, which every way out of the
    // reads passes through, the sample's hand-off, the quota wall and a throw
    // included. When the run goes on, `setStreaming(true)` below lands in the
    // same render, so the button is never enabled in between.
    setStarting(true);
    let uid: string | null;
    try {
      // Resolve the user from the session (reads local storage — the same
      // reliable source the API calls use). getUser() makes a network round-trip
      // that can transiently return null and silently skip the save.
      const { data: { session } } = await supabase.auth.getSession();
      uid = session?.user?.id ?? userId ?? null;
      // Remembered here rather than after a successful save, which is where it
      // used to happen. The quota branch below returns before any save, so the
      // upgrade buttons it renders had no buyer to attach — the one click in the
      // app most likely to be a purchase was the one least able to be credited.
      if (uid && uid !== userId) setUserId(uid);
      if (session?.user?.email) setUserEmail(session.user.email);
      // The sample notes already have their pack. Opened from lib/demo-packs, or
      // the copy this account holds, instead of a full generation of paragraphs
      // we wrote — and ahead of the meter, because it spends nothing
      // (lib/sample-match.ts, lib/open-demo-pack.ts).
      const pastedSample = !fromTopic && mode === "text" && uid ? sampleNotesLocale(notes) : null;
      if (uid && pastedSample !== null) {
        const sampleId = await openSamplePack(supabase, uid, samplePackLocale(pastedSample, locale));
        if (sampleId === null) setError(t("onboarding.demoFailed"));
        else router.push(samplePackHref(sampleId));
        return;
      }
      if (uid) {
        // Read again rather than trusting the meter drawn on mount: a pack
        // generated in another tab, or half an hour of pasting, and the number
        // on screen is last's. Counted from api_usage (generations), not from
        // current packs, so the quota can't be reset by deleting packs — and
        // over the server's own UTC month, see lib/usage-month.ts.
        const { allowance, plan: userPlan, error: usageError } =
          await readAllowance(supabase, uid, "generate", PLAN_PACK_QUOTA);
        // Replace the number on every answer, including no answer. Keeping the
        // mount-time count after this refresh failed would leave a stale meter
        // beside any quota refusal the server returns below.
        setUsage(allowance);
        setPlan(userPlan);
        // A count that failed is not a month with nothing used. This branch is a
        // courtesy that saves a round trip; when it can't be answered the request
        // goes to the server, which has the service role and the last word.
        if (usageError) {
          console.error("[upload] couldn't count this month's packs:", usageError);
        } else if (allowance) {
          // Only the free plan has a visible pack cap now — Pro and Max are
          // unlimited, guarded server-side by the fair-use caps in lib/rate-limit.
          //
          // `=== "free"` and not `!== "pro" && !== "max"`, because readPlan
          // answers null when the read failed — which arrives here as a null
          // allowance and no refusal. enforcePlanQuota in lib/rate-limit.ts is
          // what actually refuses, with the service role and no client to lie to
          // it. So an unknown plan goes to the server and the server decides —
          // guessing "free" here would tell a subscriber they had run out of free
          // packs they don't have, and hand them an upgrade button for their own
          // plan. And the plan rather than the ceiling being finite, because the
          // sentence below says "free packs" and sells the free plan's upgrade.
          if (userPlan === "free" && allowance.used >= allowance.quota) {
            // The same number the sentence quotes, from the same place the server
            // counts against — a literal here would be a third copy, and the one
            // nothing checks.
            setError(t("upload.errQuotaFree", { quota: allowance.quota }), "free");
            return;
          }
        }
      }
    } finally {
      setStarting(false);
    }

    // Reset and switch to the live streaming view — cards appear as the model writes them.
    setStudyGuide([]); setKeyConcepts([]); setFlashcards([]);
    packPutBack.current = false;
    setSaved(false); setPackId(null); setTitle(""); setTruncated(false); setFirstEverPack(false);
    // Whatever edit failed belonged to the pack being replaced. Left standing,
    // it would sit over the new one warning about a card that is no longer on
    // the screen.
    setEditFailed(false);
    setGenFailed(false);
    setConfirmRegen(false);
    topicBehindPack.current = null;
    builtFromTopic.current = fromTopic;
    setRunIsTopic(fromTopic);
    const run = ++runSeq.current;
    const abandoned = () => run !== runSeq.current;
    cardsAsked.current = false;
    movedByHand.current = false;
    // The row about the last pack saved here comes down while this run is the
    // pack the screen is about. Only the row: the marker stays in the tab, a
    // save below writes over it, and a run that ends with no pack puts the row
    // back (the `finally`). Removing the marker here left a refused or failed
    // run on an empty form with nothing naming the pack that IS saved.
    setLastSaved(null);
    // Whatever unsaved pack this run replaces is gone from the device too: the
    // button that started it over an unsaved pack asked first. Ahead of the
    // busy flag, like everything else here that is not inside the try.
    unsaved.current = null;
    unsavedWrittenAt.current = null;
    if (uid) clearUnsavedPack(uid);
    const startedAt = Date.now();
    setStreaming(true);
    // This tab is the one writing the pack from here to the `finally`, and it
    // is not waiting on anybody else's.
    stopWaiting.current?.();
    liveRun.current = run;

    // Accumulate in locals (React state is async and would go stale across the read loop).
    const acc = { title: "", steps: [] as StudyStep[], concepts: [] as KeyConcept[], cards: [] as Flashcard[], stopped: false };

    // Each line is coerced rather than cast. The stream is model output: one
    // card whose question arrived as an object used to reach React and take
    // down the screen the student was watching their pack appear on, thirty
    // seconds and one monthly pack in. A line that can't be salvaged is
    // dropped and the other twenty-three cards still land.
    // What this run has so far, as lib/unsaved-pack.ts keeps it. The arrays
    // are `acc`'s own, so the copy the screen holds is never behind the stream.
    const holding = (complete: boolean): UnsavedPack => ({
      title: acc.title, steps: acc.steps, concepts: acc.concepts, cards: acc.cards,
      fromTopic, complete, startedAt,
    });
    // On the device as it arrives, at most once a second: the row is written
    // by this screen after the stream ends, so until then a reload, the
    // "My packs" link or a dropped tab was the whole pack. The effects above
    // write the last of it on the way out.
    const keepArrived = () => {
      if (!uid) return;
      unsaved.current = { uid, pack: holding(false) };
      const now = Date.now();
      if (!unsavedWriteDue(unsavedWrittenAt.current, now)) return;
      unsavedWrittenAt.current = now;
      keepHeld(unsaved, liveRun.current === run ? now : null);
    };
    // And between items, once a second, so a model that pauses for longer than
    // the window is not read by another tab as a stream that died. Only what
    // this run has put there: nothing before the first item, and nothing after
    // the screen walked away. Cleared in the `finally`, which every way out of
    // the run passes through.
    const beat = window.setInterval(() => {
      if (abandoned() || liveRun.current !== run || unsaved.current === null) return;
      const now = Date.now();
      if (!unsavedWriteDue(unsavedWrittenAt.current, now)) return;
      unsavedWrittenAt.current = now;
      keepHeld(unsaved, now);
    }, UNSAVED_PACK_BEAT_MS);

    const handleItem = (parsed: unknown) => {
      // Walked away from: nothing more of this pack goes on the screen.
      if (abandoned()) return;
      const obj = parsed as GenItem;
      if (!obj || typeof obj !== "object") return;
      if (obj.t === "title") {
        const title = coerceTitle(obj.title, "");
        if (!title) return;
        acc.title = title;
        setTitle(title);
        keepArrived();
      } else if (obj.t === "step") {
        const step = coerceStep(obj, acc.steps.length);
        if (!step) return;
        acc.steps.push(step);
        setStudyGuide([...acc.steps]);
        keepArrived();
      } else if (obj.t === "concept") {
        const concept = coerceConcept(obj);
        if (!concept) return;
        acc.concepts.push(concept);
        setKeyConcepts([...acc.concepts]);
        keepArrived();
      } else if (obj.t === "card") {
        const card = coerceCard(obj);
        if (!card) return;
        acc.cards.push(card);
        setFlashcards([...acc.cards]);
        keepArrived();
      } else if (obj.t === TRUNCATED_T) {
        // The route's last line, sent when the model reached its ceiling
        // rather than the end of the pack. Everything above this arrived
        // whole and is kept; this only says there was meant to be more.
        setTruncated(true);
      } else if (obj.t === STOPPED_T) {
        // The route's last line when the provider stopped before the model
        // did. Only noted here: what it means depends on whether a pack
        // arrived at all, which isn't known until the flush.
        acc.stopped = true;
      }
    };

    try {
      const res = await fetchWithDeadline("/api/generate", {
        method: "POST",
        signal: leaveSignal(),
        headers: { "Content-Type": "application/json", ...(await getAuthHeaders()) },
        // One of the two and never both — the route refuses a body carrying
        // both before it counts anything. `undefined` is how a field is left
        // out: JSON.stringify drops it, so a topic pack posts no `notes` key at
        // all, and one object literal keeps the keys readable to
        // tests/generate-body.test.ts.
        body: JSON.stringify({ notes: fromTopic ? undefined : notes, topic: fromTopic ? topic.trim() : undefined, stream: true, language: locale }),
      }, { ms: AI_REQUEST_DEADLINE_MS, message: t("common.timedOut") });
      if (!res.ok) {
        // Streaming route, so the success path owns res.body and only the
        // failure path can read a JSON body.
        const r = await readApi<unknown>(res);
        const message = r.ok ? t("common.error") : apiErrorMessage(r, t, "common.error");
        // Only a spent pack quota gets the upgrade CTA. A rate-limit refusal
        // also arrives as a translated message here, but upgrading wouldn't
        // lift it, so offering the upsell would be a lie.
        if (!r.ok && r.code === "quota_packs_free") {
          setError(message, "free");
          setStreaming(false);
          return;
        }
        if (!r.ok && isAiOutageCode(r.code)) setAiFailure(message);
        throw new UserFacingError(message);
      }
      // Read before the body, because the body is a stream this function
      // spends the next half-minute in and the header is already here.
      setFirstEverPack(res.headers.get("X-First-Pack") === "1");
      // Metered by the route the moment it accepted this, so the count the
      // meter was drawn from is already one behind. Taken back below if the
      // stream turns out to have carried no pack, which is the one case the
      // route refunds after having answered 200.
      setUsage(spendOne);

      if (!res.body) throw new Error("200 with no body to read");

      const reader = res.body.getReader();
      const decoder = new TextDecoder();
      const items = createJsonObjectStream(handleItem);
      for (;;) {
        const { done, value } = await readWithStallDeadline(
          reader,
          undefined,
          t("common.timedOut"),
        );
        if (done) break;
        items.push(decoder.decode(value, { stream: true }));
      }
      // Final decode with stream:false flushes any trailing partial multi-byte
      // character — a card ending mid-emoji or mid-accent would otherwise be
      // corrupted into U+FFFD.
      items.push(decoder.decode());
      items.flush();

      // Built before the check rather than after it, so "is this a pack" is
      // asked of the same four fields that would have been saved — and asked
      // with `isEmptyPack`, which is the function /api/generate's non-streaming
      // path refuses on and the one `isKeptItem` was written to mirror on the
      // streaming path. This screen used to spell the rule out itself, which
      // made three sentences that happened to agree; tests/billed-when-kept.ts
      // pins the streaming pair together and there is now nothing left here to
      // drift.
      const pack = packUpdate(
        acc.title || t("upload.untitledPack"), acc.steps, acc.concepts, acc.cards);

      if (isEmptyPack(pack)) {
        // The route refunded this before it closed the stream — same rule, one
        // definition — so the pack added to the meter up there was never spent.
        // Left standing it says two of three used on the same screen that is
        // about to say the generation didn't work, and stays wrong until
        // something reloads the page.
        setUsage(refundOne);
        throw new UserFacingError(t("upload.errEmpty"));
      }

      // Half a pack whose provider went away, arriving as a stream that closed
      // cleanly. Until the route said so this read as success: the half was
      // saved as the whole and the student was never offered the rest. Thrown
      // rather than handled here so it takes the path a dropped connection
      // takes — the catch below, "That pack stopped partway", Save and Retry —
      // and not one of its own that could drift from it. After the empty check,
      // so a stop before the first card is still refunded and said as that.
      if (acc.stopped) throw new Error("the provider stopped before the pack was finished");

      if (!abandoned()) setTitle(pack.title);

      // Persist using the session-derived uid, so the save never silently skips
      // because auth state hadn't resolved yet.
      if (!uid) {
        setError(t("upload.errSignedOutSave"));
      } else {
        // `.select("id")`, not `.select()`. The id is the only thing this
        // screen wants back, and a bare select asks for the row — so the pack
        // that has just gone up the wire came straight back down it, every
        // card and the whole study guide, on a phone, before anything here
        // would say "Saved". See tests/pack-counts.test.ts.
        //
        // On the device through the insert, marked with the title it is sent
        // under, and off it only when an id comes back. It used to be cleared
        // first, so that a page reloaded with the write in the air would not
        // offer a second copy — and a reload then, or a tab the phone dropped,
        // came back to an empty form whenever the write had not landed. The
        // mark is what stops the second copy now: a pack that carries it is
        // looked for in the library before it is inserted again or offered as
        // unsaved (`findSavedPack`). A run the screen walked away from still
        // clears, because the copy on the device may be a newer run's.
        const whole: HeldPack = { uid, pack: { ...holding(true), title: pack.title, sentAs: pack.title } };
        if (abandoned()) clearUnsavedPack(uid);
        else {
          unsaved.current = null;
          // With the time on it while the insert is out, so a second tab waits
          // for the answer and does not call this one unsaved.
          saveUnsavedPack(uid, unsavedPackWritten(whole.pack, Date.now()));
        }
        const { data: savedData, error: saveError } = await supabase.from("packs")
          .insert({ user_id: uid, ...pack }).select("id").single();
        if (saveError) {
          // A whole pack with no row this screen knows of: kept for a reload,
          // as "isn't saved yet", still marked as sent.
          saveUnsavedPack(uid, whole.pack);
          if (!abandoned()) unsaved.current = whole;
          // PostgREST's own sentence used to be appended to this one. It names
          // the table and the policy that refused the write, it arrives in
          // English in all nine locales, and the student reading it has just
          // spent one of three monthly packs — none of that is theirs to debug.
          // The banner it sets offers a retry, which is the part they can use.
          console.error("[upload] pack save failed:", saveError);
          if (!abandoned()) setError(t("upload.errSaveFailed"));
        } else if (savedData) {
          // On the insert coming back, not on the generation finishing: a pack
          // that streamed and then failed to save is not a pack this account
          // has. `trackFirstPack` is the once-per-account guard, so the two
          // save paths on this screen can both call it.
          trackFirstPack(uid);
          // The lecture this pack was made from, kept so the quiz and the
          // tutor can answer out of it later. Not awaited and never reported:
          // the pack is saved, the screen says so, and on a database without
          // `packs.source_text` this does nothing at all. See lib/pack-source.ts.
          // Not for a topic pack: see `builtFromTopic`. `notes` is this run's
          // own, read when it started, so a run walked away from keeps its
          // lecture too.
          if (!fromTopic) void saveSourceText(supabase, savedData.id, uid, notes);
          // A run the screen walked away from stops here. Its pack is saved and
          // in the library with the rest, but not this screen's to edit any
          // more: its id stays off the screen, so nothing here can autosave
          // over the row.
          if (!abandoned()) {
            setPackId(savedData.id);
            // The id is back: the copy kept on the device through the insert goes.
            clearUnsavedPack(uid);
            // And the tab remembers which pack that was, so a reload or Back
            // to this screen can name it instead of opening on an empty form.
            writeLastSavedPack(uid, savedData.id, pack.title);
            // The account owns a pack now, so "New pack" brings the form back
            // without the ready-made offer the mount's read left standing.
            setOwnsPack(true);
            setSaved(true);
            if (draftCarried && !fromTopic) clearPendingNotes();
            // /try's subject too, whatever this pack was built from: a pack
            // saved here is the end of the walk it was carried for.
            clearTryTopic();
            clearCheckoutDraft(uid);
            draftSpent.current = true;
            clearUploadDraft(uid);
            // The row and the screen agree, so nothing is owed yet. Without this
            // the first render after a generation finds content that matches no
            // stamp at all and writes the pack straight back over itself.
            written.current = stamp(pack);
          }
        }
      }
    } catch (err) {
      console.error("[upload] generation failed:", err);
      if (abandoned()) return;
      // With part of a pack on screen, a failure with no sentence of its own is
      // the stream breaking partway — a dropped connection, or the provider's
      // stop above — and it says that under "That pack stopped partway", not
      // "Something went wrong". With nothing on screen it is still the input
      // view's generic line, because "before the pack was finished" would
      // describe a pack that never started.
      const partway = acc.steps.length > 0 || acc.concepts.length > 0 || acc.cards.length > 0;
      // What arrived is what "Keep these cards" saves, and it is kept for a
      // reload as well: the generation is spent either way.
      if (uid && partway) {
        unsaved.current = { uid, pack: holding(false) };
        keepHeld(unsaved, null);
      }
      // A request that never reached the server is the connection, and says so.
      setError(userMessage(err, partway ? t("upload.genStoppedBody") : t(nothingArrivedKey(err))));
      // Set even when nothing arrived. With no cards the panel this drives is
      // not rendered at all — the input view comes back on its own and
      // Generate is right there — so this only ever shows itself on the case
      // it is for, and is cleared by the next attempt either way.
      setGenFailed(true);
    } finally {
      window.clearInterval(beat);
      if (liveRun.current === run) liveRun.current = null;
      setStreaming(false);
      // Every way out of the run, the refusals that return from inside the
      // `try` included: the last-saved row back over the form when the run
      // brought nothing, and not beside a pack it did bring. Not for a run the
      // screen walked away from, whose form is no longer this one.
      if (!abandoned()) {
        setLastSaved(lastSavedAfterRun({
          marker: readLastSavedPack(uid),
          arrived: acc.steps.length > 0 || acc.concepts.length > 0 || acc.cards.length > 0,
          unsavedHeld: unsaved.current !== null,
        }));
      }
    }
  }

  /**
   * Send whatever is pending, now, and say so on screen if it didn't land.
   *
   * Still wired to each editor's Save button and to the title's blur, which is
   * where a student expects the word "Save" to mean the thing happened rather
   * than the thing was scheduled. Reads the ref rather than the state it was
   * rendered with: a click handler runs before the next render either way, but
   * this way there is one answer to "what is unsaved" and every path asks it.
   *
   * Surfacing the failure matters more here than anywhere else in the app —
   * there is no second Save button behind this one, so a dropped write that
   * says nothing is a rewritten card that is simply gone.
   */
  async function saveEdits() {
    const w = editWrite(draft.current, written.current);
    if (!w) return;
    const ok = await sendEdits(w);
    if (ok) written.current = w.stamp;
    setEditFailed(!ok);
  }

  /**
   * The autosave. Every editor field already updates React state on each
   * keystroke, so the edit is on screen immediately; this is what makes it also
   * be true. Debounced, and guarded by `pendingWrite` — which is what stops
   * "New pack" from writing four empty arrays over the pack it just cleared,
   * since that button nulls the pack id in the same batch.
   */
  useEffect(() => {
    draft.current = {
      target: packId,
      owner: userId,
      payload: packUpdate(title, studyGuide, keyConcepts, flashcards),
      streaming,
    };
    // Nothing while a pack is still arriving, and nothing that would leave the
    // row with fewer steps, concepts or cards than it has — see
    // lib/upload-autosave.ts.
    const w = editWrite(draft.current, written.current);
    if (!w) return;
    /**
     * Only the newest run gets to speak. Two writes can be in the air at once —
     * the debounce fires, and a keystroke during the round trip arms a second
     * one — and whichever answers last would otherwise own the banner. A slow
     * success landing after a fast failure would clear a warning about an edit
     * that really is unsaved, which is the whole bug wearing a different hat.
     *
     * The stamp deliberately isn't guarded: a write that landed, landed, and
     * recording a superseded one only costs one redundant rewrite that the next
     * comparison settles. Forgetting it costs the same rewrite and a banner.
     */
    let alive = true;
    const timer = setTimeout(() => {
      void sendEdits(w).then((saved) => {
        if (saved) written.current = w.stamp;
        if (alive) setEditFailed(!saved);
      });
    }, AUTOSAVE_MS);
    return () => { alive = false; clearTimeout(timer); };
  }, [streaming, packId, userId, title, studyGuide, keyConcepts, flashcards]);

  /**
   * The debounce leaves a hole exactly where it matters: type, then leave
   * inside the window, and the timer is cleared by the same teardown that ends
   * the screen. So the last thing this page does is send what it still owes.
   *
   * `visibilitychange` as well as unmount, because a phone is the case being
   * protected and a phone rarely unmounts anything — it backgrounds the browser
   * or the tab gets swiped away, and `beforeunload` is not reliably delivered
   * for either. Hanging this on every switch costs nothing when there is
   * nothing to send, which is almost always.
   */
  useEffect(() => {
    const flush = () => {
      const w = editWrite(draft.current, written.current);
      if (!w) return;
      // No banner on this path — the screen is already gone or going. The stamp
      // still only moves on success, so a write that fails while the tab was
      // hidden is sent again rather than forgotten.
      void sendEdits(w).then((saved) => {
        if (saved) written.current = w.stamp;
      });
    };
    const onHide = () => { if (document.visibilityState === "hidden") flush(); };
    document.addEventListener("visibilitychange", onHide);
    return () => {
      document.removeEventListener("visibilitychange", onHide);
      flush();
    };
  }, []);

  // ── The exam this pack is for ────────────────────────────────────
  //
  // Guarded, and by the same reasoning as the pack page's own Save: this is a
  // check-then-insert against (user_id, pack_id), and two presses that overlap
  // both find no row and both insert one. A second `exam_dates` row reads back
  // through `.single()` the same way none does, so the countdown and the study
  // plan the date was set for both vanish.
  const saveExam = useSingleFlight(runSaveExam);

  // The date is an argument rather than read from `examInput`, because the
  // carried answer below is written in the same render that sets the field:
  // `setExamInput` lands a render later, so a version that read the state
  // would find the empty string it was called to replace.
  async function runSaveExam(date: string) {
    if (!date || !userId || packId === null) return;
    setExamFailed(false);
    const { error } = await saveExamDate(supabase, userId, packId, date);
    if (error) {
      console.error("[upload] couldn't save the exam date:", error);
      // Into the field, which matters for the carried answer below: that one
      // was typed two screens ago and is not on this one, so a refused write
      // would otherwise leave a red line over an empty box and nothing to
      // press again. Here the date is back in the input and its own Save is
      // the retry.
      setExamInput(date);
      setExamFailed(true);
      return;
    }
    // Consumed. If it came from onboarding it must not land on the next pack
    // too; if it was typed here there was nothing to clear.
    clearExamIntent(userId);
    setExamSaved(true);
  }

  /**
   * The answer from onboarding, landing on the first pack there is to put it
   * on. They typed a date two screens ago and asking again here would be the
   * app forgetting in front of them — so it is written, and the field below
   * shows it saved rather than asking.
   *
   * The ref rather than `examSaved`, because a failed write must not re-arm on
   * the next render — the handler puts the refused date in the field instead,
   * and its Save button is the retry.
   *
   * Nothing is set here directly: the carried date is passed to the write, and
   * the state this moves is moved from inside it, after the round trip.
   */
  useEffect(() => {
    if (!saved || packId === null || !userId || carriedExam.current) return;
    const carried = readExamIntent(userId);
    if (!carried) return;
    carriedExam.current = true;
    void saveExam(carried);
  }, [saved, packId, userId, saveExam]);

  // Re-attempt saving the currently-shown pack (used by the "couldn't save"
  // banner). Resolves the user from the session every time so it works even
  // if the original save was skipped.
  // Guarded: this inserts a pack, and twice means two identical packs in a
  // library the student then has to tidy up themselves.
  const retrySave = useSingleFlight(runRetrySave);

  async function runRetrySave() {
    setRetrying(true);
    setError(null);
    let keepAgain = () => {};
    try {
      const { data: { session } } = await supabase.auth.getSession();
      const uid = session?.user?.id;
      if (!uid) {
        setError(t("upload.errSignedOutRetry"));
        return;
      }
      const row = packUpdate(title, studyGuide, keyConcepts, flashcards);
      // The insert that already went out for this pack, if one did: the first
      // save's, or an earlier press of this button. Its answer never arrived,
      // which is not the same as its row never landing, so the library is
      // asked for that row before another is written (`savePackOnce`).
      const sent = savedLookupFor(uid, unsaved.current?.pack);
      // On the device through the insert, as on the first save, and held again
      // if this attempt fails too — marked with the title this attempt sends.
      const shown: UnsavedPack = {
        title: row.title, steps: row.study_guide, concepts: row.key_concepts, cards: row.flashcards,
        fromTopic: builtFromTopic.current, complete: !genFailed,
        startedAt: unsaved.current?.pack.startedAt ?? Date.now(),
      };
      const held: HeldPack = { uid, pack: { ...shown, sentAs: row.title } };
      keepAgain = () => { unsaved.current = held; keepHeld(unsaved, null); };
      unsaved.current = null;
      // While the library is being asked, the copy keeps the title the earlier
      // insert went out under (a reload then must still look for that row), or
      // no mark at all when nothing was ever sent.
      saveUnsavedPack(uid, sent ? { ...shown, sentAs: sent.title } : shown);
      // The id and nothing else, for the reason the first save says. This one
      // is worse to get wrong: it is the second attempt at a pack the student
      // has already paid a monthly generation for, pressed on a connection
      // that has already dropped one save.
      const once = await savePackOnce(supabase, {
        userId: uid, row, sent, beforeInsert: () => { saveUnsavedPack(uid, held.pack); },
      });
      if (!once.ok) {
        console.error("[upload] retry save failed:", once.error);
        keepAgain();
        setError(t("upload.errSaveFailed"));
      } else {
        clearUnsavedPack(uid);
        setPackId(once.id);
        // Written or found in the library, it is a saved row either way.
        writeLastSavedPack(uid, once.id, row.title);
        setOwnsPack(true);
        setSaved(true);
        trackFirstPack(uid);
        if (draftCarried && !builtFromTopic.current) clearPendingNotes();
        clearTryTopic();
        clearCheckoutDraft(uid);
        draftSpent.current = true;
        clearUploadDraft(uid);
        // A row just written matches the screen. One found in the library is
        // the pack as it was first sent, and may be behind what the student
        // has rewritten since: no stamp, so the autosave sends the screen.
        written.current = once.adopted ? null : stamp(row);
        // Same as the first save path: the notes are still in the box, and
        // this is the row they belong to — unless the pack came from a topic,
        // when whatever is in the box had nothing to do with it.
        if (!builtFromTopic.current) void saveSourceText(supabase, once.id, uid, notes);
      }
    } catch (e) {
      // The last chance at keeping a pack that has already been paid for in
      // model tokens and monthly quota. A throw used to leave this button
      // disabled, which is the same as losing the pack.
      console.error("[upload] retry save failed:", e);
      keepAgain();
      setError(t("upload.errSaveFailed"));
    } finally {
      setRetrying(false);
    }
  }

  const hasContent = studyGuide.length > 0 || keyConcepts.length > 0 || flashcards.length > 0;
  // What a file let go on the page asks before it is taken: the condition the
  // picker below is drawn under, and nothing looser.
  useEffect(() => { pickerDrawn.current = !hasContent && !streaming; });
  // The selected files are the ones last read and their text is still in the
  // notes box, so reading them again would only say it twice.
  const filesRead = alreadyRead(readBatch, docFiles, notes);
  // The row being read stays on its pixel while the pack is written above it
  // and while the banners swap at the end — lib/hold-place.ts.
  useHoldPlace({ showing: hasContent || streaming, streaming, saved });
  // The ready banner's own Start studying, which the bar at the foot steps aside for.
  const startStudying = useRef<HTMLAnchorElement>(null);
  // The ready banner's heading takes the focus when the pack lands: the
  // Generate button left with the form, so until this the focus sat on <body>
  // from the press to the end and nothing said the pack was ready. So does a
  // run nothing here was pressed for, a subject carried from /onboarding; only
  // a pack put back does not. Whether it scrolls there too is
  // lib/pack-ready-focus.ts.
  const packReady = Boolean(saved && packId && !streaming);
  const readyHeading = usePackReadyFocus<HTMLHeadingElement>(packReady, packPutBack);

  /**
   * Both length rules, before the press instead of after it.
   *
   * Under the floor the button used to be disabled with no explanation of what
   * would enable it, beneath a sentence promising a different number. Over the
   * ceiling the button took the click, sent the body, and came back with a 413
   * — and the usual way to be over it is not a paste at all but an extraction
   * that filled this box itself. See lib/notes-limits.ts.
   */
  const hint = notesHint(notes);

  /**
   * Whether the warning about a half-read file is still about what's on screen.
   *
   * Derived rather than stored, for the same reason `asking` below is: the box
   * it describes is a textarea, and a claim held in state outlives the thing it
   * was a claim about. Paste over the extraction and the warning goes with it.
   */
  const cutShort = isStillCutShort(cutShortAt, notes);

  /**
   * Whether "New pack" is about to destroy the only copy of something.
   *
   * Derived rather than stored, so a pack that finishes saving while the
   * question is on screen takes the question away with it — the retry button
   * sits a few pixels above, and answering "yes, throw it away" to a pack that
   * has since been saved would be answering a question that stopped being true.
   */
  const asking = !saved && (studyGuide.length > 0 || keyConcepts.length > 0 || flashcards.length > 0);

  /**
   * The way out for a student with no notes at all, paper included.
   * Onboarding's big button sends everybody here, and the no-notes offer sat
   * below it after an "or" — so the student who pressed it with nothing to
   * paste found a 200-character floor and a file picker, and no card anywhere.
   * The same component and the same line as onboarding, so it stays the same
   * offer.
   *
   * Only to an account that owns no pack, the sample included: one that holds
   * any has made its own or already taken this one, and a second tap would
   * write the same sample twice. Not while the read is out or after it failed
   * — `false`, not "not true". And not beside either carry notice:
   * `carry=lost` already carries this button, and `carry=notyours` came
   * holding cards.
   *
   * Written once and drawn in one of two places (`offerAfterBox`): above the
   * notes box from `sm` up, and under the box and its Generate row on a phone.
   * Above it on a 320px phone, it was the block that pushed the box the new
   * account came for wholly under the bottom nav. One place at a time, never
   * one shown and one hidden by CSS: the button writes a pack.
   */
  const noNotesOffer = ownsPack === false && !carryLost && !carryNotYours ? (
    <div className={offerAfterBox ? "mt-6" : "mb-6"}>
      <p className="mb-3 max-w-[var(--measure)] text-sm leading-relaxed" style={{ color: S.prose }}>{t("onboarding.noNotesHint")}</p>
      <DemoPackOffer userId={userId} />
    </div>
  ) : null;

  /**
   * The free wall, written once and drawn in one of two places (`wallAtTop`).
   * Still the only place `upgrade_shown` is fired from on this screen — the
   * event counts how often the wall is reached, so moving the box must not
   * move it.
   */
  // The press answered, in words, while the run's reads are out: the line the
  // stream opens with, so the sentence does not change when it takes over.
  const startingLine = starting ? (
    <div className="mt-4 flex items-center gap-3">
      <div className="h-4 w-4 shrink-0 animate-spin rounded-full border-2 border-t-transparent"
        style={{ borderColor: S.primary, borderTopColor: "transparent" }} />
      <p role="status" className="min-w-0 text-sm font-semibold [overflow-wrap:anywhere]" style={{ color: S.text }}>
        {t(topicOpen ? "growth.try.stepTopic" : "upload.streamReading")}
      </p>
    </div>
  ) : null;

  const freeWall = error && quota ? (
    <div className="mt-4 rounded-xl px-4 py-3"
      style={{ background: "color-mix(in srgb, #F59E0B 12%, var(--bg))", border: "1px solid #F59E0B" }}>
      <p role="status" className="text-sm" style={{ color: "#F59E0B" }}>{error}</p>
      <UpgradePrompt kind={quota} userId={userId} email={userEmail} />
    </div>
  ) : null;

  return (
    <div className="min-h-screen font-sans" style={{ background: S.bg, color: S.text }}>
      {/* `py-2` below `sm`: part of the phone header — see the heading below. */}
      <nav className="mx-auto flex max-w-3xl items-center justify-between px-4 sm:px-6 py-2 sm:py-6">
        <Link href="/" className="relative tap flex min-w-0 items-center gap-2">
          <NavLogo size={40} />
          <span className="truncate text-xl font-semibold">Stydra</span>
        </Link>
        <Link href="/dashboard" className="btn-ghost px-4 py-2 text-sm">
          {t("upload.myPacks")}
        </Link>
      </nav>

      <main id="main" tabIndex={-1} className="mx-auto max-w-3xl px-4 sm:px-6 pb-24">

        {/* ── Input form ──────────────────────────────────────────── */}
        {!hasContent && !streaming && (
          <>
            {/* The pack this tab just saved, when the screen was reloaded or
                come Back to: its name and the two ways into it, above a form
                that otherwise opens empty with Generate greyed out and reads
                as "your pack is gone". Not a notice about a failure, so the
                ready banner's colours rather than amber. The links wrap under
                the sentence and the title breaks inside its own line, so a
                long one cannot push the row wider than a 320px screen. See
                lib/last-saved-pack.ts. */}
            {lastSaved && (
              <div data-last-saved-pack ref={showFromTop} className="mb-6 rounded-xl px-4 py-3"
                style={{ background: "color-mix(in srgb, var(--primary) 14%, var(--bg))", border: `1px solid ${S.primary}` }}>
                <div className="flex items-start gap-3">
                  <p role="status" className="min-w-0 flex-1 py-1 text-sm font-medium [overflow-wrap:anywhere]" style={{ color: S.text }}>
                    {t("upload.savedRow", { title: lastSaved.title || t("upload.untitledPack") })}
                  </p>
                  <button type="button" aria-label={t("common.dismiss")}
                    onClick={() => { clearLastSavedPack(lastSaved.uid); setLastSaved(null); }}
                    className="-m-2 flex h-11 w-11 shrink-0 items-center justify-center rounded-lg"
                    style={{ color: S.muted }}>
                    <Icon name="x" weight={2.25} aria-hidden size={15} />
                  </button>
                </div>
                <div className="mt-2 flex flex-wrap gap-3">
                  <Link href={`/pack/${lastSaved.packId}?study=1`}
                    className="btn-glow inline-flex min-h-11 items-center px-5 py-2.5 text-sm">
                    {t("pack.startStudying")}
                  </Link>
                  <Link href={`/pack/${lastSaved.packId}`}
                    className="btn-ghost inline-flex min-h-11 items-center px-5 py-2.5 text-sm">
                    {t("upload.savedRowOpen")}
                  </Link>
                </div>
              </div>
            )}
            {/* The phone header. Onboarding sends every new account here, and
                at 320x568 the nav, a 30px heading (four lines in Sinhala), its
                sentence and a tab row two or three rows deep put the notes box
                they came for wholly under the bottom nav in all ten locales.
                Below `sm`: the nav at `py-2`, the heading at `text-2xl`, its
                sentence left to the tabs and the box (which say the same),
                `mb-4` under it, and the tabs one row of three. From `sm` up
                nothing moves. tests/upload-phone-header.test.ts. */}
            <div className="mb-4 sm:mb-8">
              <h1 className="font-display text-2xl sm:text-4xl font-bold">{t("upload.heading")}</h1>
              <p className="mt-2 hidden max-w-[var(--measure)] text-base sm:block" style={{ color: S.prose }}>
                {t("upload.headingSub")}
              </p>
              {/* Nothing spent, nothing to meter. "0 of 3 packs" is a true
                  sentence and a terrible first word: the screen where somebody
                  is about to make the thing they signed up for opened by
                  counting what they have left of it. From the second pack on
                  the meter is information they can act on — it is their own
                  usage by then — so it comes back the moment there is a number
                  in it. `LastFreePack` goes with it because it only ever fires
                  at the top of the range anyway.

                  Truthiness rather than `>= 1`, and not to be clever: a count
                  compared against a number written into a screen is how a
                  quota gets decided twice, and tests/plan-quota.test.ts scans
                  for exactly that shape. This is not that — it asks whether
                  anything has been made yet, which is a fact about the account
                  and not about what the plan allows — and the way to say so is
                  to not write the number. */}
              {usage && Boolean(usage.used) && (
                <div className="mt-3">
                  <UsageMeter used={usage.used} quota={usage.quota} label={t("upload.packsMeter")} />
                  <LastFreePack plan={plan} used={usage.used} quota={usage.quota}
                    userId={userId} email={userEmail} />
                </div>
              )}
              {/* Arrived at the cap: the wall, before the box that asks for
                  notes it would refuse. See `wallAtTop`. */}
              {wallAtTop && freeWall}
            </div>

            {/* The pack is in this browser and nothing on this screen said so.
                Both notices below are answers to a `?carry=` mark that /claim
                put in the URL, and the way onto this screen that strands a
                pack carries no mark at all: the "use a photo instead" link
                under a finished demo goes to `/auth?redirect=/upload`, signup
                sends anything that isn't /claim through onboarding, and
                onboarding's `router.replace(next)` drops them here with a
                clean URL. First screen after signup, empty form, six cards
                they watched being built sitting a key away until the seven-day
                expiry in lib/pending-pack.ts throws them out.

                This banner was already the right sentence for that; it was
                only ever mounted on the signed-in home, which is not on the
                path. It self-gates on `readPendingPack`, so every other
                arrival renders nothing, and it cannot collide with the two
                below: `carry=lost` means there is no stash and `carry=notyours`
                means the age rule refuses it, and both make it null. Fixing
                the one link would have left the next `?redirect=` to find the
                same hole. */}
            <PendingPackBanner accountCreated={accountCreated} />

            {/* Amber and `status`, not red and `alert`, for the same reason as
                the notice further down: nothing failed and there is nothing to
                retry — the pack simply isn't here, and what to do instead is
                the second half of the sentence. Above the tabs because it is
                the answer to "why am I looking at this", which is the question
                they have before they have any other. */}
            {carryLost && (
              <div className="mb-6 rounded-xl px-4 py-3" style={CARRY_NOTICE}>
                <p role="status" className="text-sm" style={CARRY_TEXT}>{t("upload.carryLost")}</p>
                {/* The same offer as the last screen of signup, and the same
                    component so it stays the same offer. They came here for a
                    pack and there isn't one; "make another" is a wait and a
                    generation that can fail, and this is a real pack in a
                    second. It sits inside the notice because it is the second
                    half of the sentence above it, not a separate suggestion.

                    Under the same gate as the offer below the tabs: only to an
                    account that owns no pack, the sample included, and not
                    while the read is out or after it failed. A student whose
                    carried pack went missing may still hold packs of their
                    own, or the sample already, and a tap would write it twice.
                    The sentence above stands either way. */}
                {ownsPack === false && (
                  <div className="mt-3">
                    <DemoPackOffer userId={userId} />
                  </div>
                )}
              </div>
            )}

            {/* The other carry-over story, and deliberately not the same one.
                Nothing failed here: the pack is in this browser, the age rule
                in lib/pending-pack.ts says it may not be attached to an
                account that already existed when it was made, and the honest
                thing to offer is the text of it rather than a sentence about
                a browser that dropped it. No ready-made pack either — they
                came holding cards, and the box is right below. */}
            {carryNotYours && (
              <div className="mb-6 rounded-xl px-4 py-3" style={CARRY_NOTICE}>
                <p className="text-sm font-semibold" style={CARRY_TEXT}>{t("upload.carryNotYoursHeading")}</p>
                <p role="status" className="mt-1 text-sm" style={CARRY_TEXT}>{t("upload.carryNotYours")}</p>
                <button onClick={() => void copyStashedCards()}
                  className="btn-glow px-5 py-2.5 mt-3 text-sm">{carryCopyLabel}</button>
              </div>
            )}

            {/* Wraps, because these labels are translated and this row is 288px
                wide on a 320px phone. Unwrapped, the tabs shrink to min-content
                and break mid-label — two lines in English, three in French and
                Japanese — and German is wider than even that floor, so the last
                tab painted past the viewport and the whole page scrolled
                sideways into nothing. A second row is the cheaper thing to
                spend; `whitespace-nowrap` is what makes the row take it.

                That is the row from `sm` up. Below it the second and third rows
                were what kept a new account's notes box under the bottom nav
                (the phone header, above), so there the row is three equal
                segments — `grid-cols-3` is `minmax(0, 1fr)`, so nothing paints
                past 288px — each the emoji over words that wrap inside it
                (`wrap-anywhere` for a word longer than its third), and at least
                44px tall. Every phone class is `max-sm:`, so the `sm` row is
                the class list it always was. */}
            <div className="flex flex-wrap gap-2 mb-6 max-sm:grid max-sm:grid-cols-3">
              {([
                { key: "text", label: t("upload.tabNotes") },
                { key: "pdf", label: t("uploads.tabFile") },
                { key: "youtube", label: t("upload.tabYoutube") },
              ] as const).map((m) => (
                <button key={m.key} onClick={() => pressTab(m.key)}
                  className={`${mode === m.key ? "btn-glow" : "btn-ghost"} px-4 py-2 text-sm whitespace-nowrap max-sm:grid max-sm:min-h-11 max-sm:content-center max-sm:px-1 max-sm:text-xs max-sm:whitespace-normal max-sm:wrap-anywhere`}>
                  <UploadTabLabel label={m.label} />
                </button>
              ))}
            </div>

            {/* The way out of the dead end the notes box can be. A phone user
                whose notes are in a notebook has nothing to paste and a
                200-character floor to clear (NOTES_MIN_CHARS), and the input
                that would have taken them was called "Upload file" — a word
                about documents, which paper notes are not. `/try` says this
                sentence to the same person and it works there. A button, not
                a line of advice: it switches the tab itself. */}
            {mode === "text" && (
              <button type="button" onClick={() => { setMode("pdf"); clearForNewInput(); }}
                className="relative tap tap-tall -mt-3 mb-6 block text-left text-sm underline underline-offset-4"
                style={{ color: S.primary }}>
                {t("uploads.photoHint")}
              </button>
            )}

            {/* The way out for a student with no notes, paper or otherwise:
                name what they are studying and the pack is built from that.
                The same shape as the line above and directly under it, so the
                two ways past an empty box read as a pair — and, unlike the
                ready-made pack below, shown to every account. A student who
                already owns a pack has as few notes on them today as one who
                doesn't. Hidden while open: the entry below carries its own
                way back. Both lines are `text-left` because a button centres
                its text: at 390 wide the photo line wraps, and its second line
                came out centred above a topic line flush to the left.

                Each answers a 44px region without looking any bigger — see
                `.tap-tall` in globals.css. Two lines of 20px need 48px of gap
                between the tabs and whatever follows, and the 12 + 12 + 24
                these sat in is exactly 48: enough only if the topic line grew
                all 24px downward and none up, so that a tap a pixel above it
                went to the photo line. It sits 8px lower instead (`-mt-1`,
                not `-mt-3`) and grows 8 up and 16 down; the page below it
                moves the same 8px. */}
            {mode === "text" && !topicOpen && (
              <button type="button" onClick={() => { setTopicOpen(true); clearForNewInput(); }}
                className="relative tap tap-tall-under -mt-1 mb-6 block text-left text-sm underline underline-offset-4"
                style={{ color: S.primary }}>
                {t("uploads.topicHint")}
              </button>
            )}

            {/* The ready-made pack, here from `sm` up — `noNotesOffer`. */}
            {!offerAfterBox && noNotesOffer}

            {/* What an earlier visit left in this form, put back — and said,
                because a box that fills itself is otherwise a mystery, and
                the student may not want it. Clear empties the form and the
                copy kept on the device. See lib/upload-draft.ts. */}
            {mode === "text" && restored && (
              <p role="status" className="mb-3 flex flex-wrap items-center gap-x-3 text-sm" style={{ color: S.muted }}>
                <span>{t("upload.restoredNotes")}</span>
                <button type="button"
                  onClick={() => {
                    setNotes(""); setTopic(""); setTopicOpen(false);
                    setReplacedNotes(null); setRestoredForm(null);
                    clearUploadDraft(userId);
                  }}
                  className="tap relative text-sm underline underline-offset-4"
                  style={{ color: S.primary }}>
                  {t("upload.clearRestored")}
                </button>
              </p>
            )}

            {/* The topic entry, in the notes box's place. One line, because a
                topic is a phrase ("AP Biology: cellular respiration") and not
                a page; a visible label, because the tab above still says
                "Notes" and this is not that. The caveat is the one honest
                thing to say about a pack from general knowledge — it is not
                their class — and it hangs off the field so a screen reader
                hears it with the question. */}
            {mode === "text" && topicOpen && (
              <>
                <label htmlFor="upload-topic" className="label mb-2 block">{t("uploads.topicLabel")}</label>
                <input type="text" id="upload-topic" value={topic}
                  onChange={(e) => setTopic(e.target.value)}
                  maxLength={TOPIC_MAX_CHARS}
                  enterKeyHint="go"
                  onKeyDown={(e) => { if (isSubmitEnter(e) && topicFits(topic)) void handleGenerate(); }}
                  placeholder={t("uploads.topicPlaceholder")}
                  aria-describedby="upload-topic-caveat"
                  className="min-h-11 w-full rounded-lg px-4 py-2.5 text-base outline-none"
                  style={{ background: S.surface, border: `1px solid ${S.border}`, color: S.text }} />
                <p id="upload-topic-caveat" className="mt-2 max-w-[var(--measure)] text-xs leading-relaxed" style={{ color: S.muted }}>
                  {t("uploads.topicCaveat")}
                </p>
                {/* Same row as the notes box's: stacked on phones, the way
                    back on the left and Generate on the right from `sm` up. */}
                <div className="mt-3 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between sm:gap-0">
                  <button type="button" onClick={() => { setTopicOpen(false); clearForNewInput(); }}
                    className="relative tap self-start text-sm underline underline-offset-4 sm:self-auto"
                    style={{ color: S.primary }}>
                    {t("uploads.topicBack")}
                  </button>
                  <button ref={topicGenerateButton} onClick={handleGenerate} disabled={starting || streaming || !topicFits(topic)}
                    className="btn-glow min-h-11 px-5 py-2.5 w-full sm:w-auto text-sm disabled:opacity-60">
                    {t("upload.generateBtn")}
                  </button>
                </div>
              </>
            )}

            {mode === "text" && !topicOpen && (
              <>
                {/* Named, because a placeholder is not a label: it is gone the
                    moment there is anything in the box, and this box is the
                    product's front door. Off-screen rather than drawn, since
                    the tab above it already says what this is to anyone who
                    can see it. */}
                <label htmlFor="upload-notes" className="sr-only">{t("upload.notesLabel")}</label>
                <textarea id="upload-notes" ref={notesBox} value={notes}
                  onChange={(e) => { setNotes(e.target.value); setReplacedNotes(null); }}
                  placeholder={t("upload.notesPlaceholder")}
                  aria-describedby="upload-notes-hint"
                  className="min-h-52 w-full sm:min-h-64 resize-y rounded-lg p-4 text-base leading-relaxed outline-none"
                  style={{ background: S.surface, border: `1px solid ${S.border}`, color: S.text }} />
                {/* The way back from an extraction that wrote over a paste.
                    Directly under the box rather than beside Generate: it is
                    about what is in the box, and the row below is about what
                    happens to it next. A button and not a dialog, because the
                    press it undoes was not worth a question — most of the time
                    the box was empty and there is nothing here to show. */}
                {replacedNotes !== null && (
                  <button type="button"
                    onClick={() => { setNotes(replacedNotes); setReplacedNotes(null); setThinExtract(false); setCutShortAt(null); }}
                    className="tap relative mt-2 block text-sm underline underline-offset-4"
                    style={{ color: S.primary }}>
                    {t("upload.restoreNotes")}
                  </button>
                )}
                {/* Stacked on phones: side by side, the primary CTA in this app
                    got squeezed into two wrapped lines at 375px, and longer
                    translations of the label make it worse. */}
                <div className="mt-3 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between sm:gap-0">
                  {/* Not a live region. React rerenders this on every
                      keystroke and a polite announcement per character is worse
                      than none, so it hangs off the textarea with
                      aria-describedby and is read with the field somebody is
                      standing in. Same call as /try — see lib/notes-limits.ts. */}
                  <p id="upload-notes-hint" className="text-xs" style={{ color: S.muted }}>
                    {hint?.kind === "short"
                      ? t("upload.needMore", { count: hint.needed })
                      : hint?.kind === "long"
                        ? t("upload.tooLong", { count: hint.over })
                        : notes.length > 0
                          ? t("upload.charCount", { count: notes.length })
                          : t("upload.minChars", { min: NOTES_MIN_CHARS })}
                  </p>
                  <button onClick={handleGenerate} disabled={starting || streaming || !canGenerate(notes)}
                    className="btn-glow px-5 py-2.5 w-full sm:w-auto text-sm disabled:opacity-60">
                    {t("upload.generateBtn")}
                  </button>
                </div>
                {/* A subject typed into the notes box. "Add 184 more
                    characters" is true and no use to somebody with no notes,
                    and this screen can already build a pack from a subject —
                    so the one press that does is offered under the sentence,
                    with their words in it. Their text stays in this box, for
                    "I have something to paste after all" to give back. See
                    `looksLikeTopic` in lib/notes-limits.ts.
                    `wrap-anywhere` because the quote is whatever they typed:
                    a button sizes itself to its longest unbreakable run, and
                    body's `break-word` does not shorten that, so one long
                    compound or code took the page 543px wide at 320. */}
                {hint?.kind === "short" && looksLikeTopic(notes) && (
                  <button type="button" disabled={starting || streaming}
                    onClick={() => {
                      topicOfferStart.current = true;
                      setTopic(notes.trim());
                      setTopicOpen(true);
                      clearForNewInput();
                    }}
                    className="tap relative mt-2 block max-w-full text-left text-sm underline underline-offset-4 wrap-anywhere disabled:opacity-60"
                    style={{ color: S.primary }}>
                    {t("upload.makeTopicInstead", { topic: notes.trim() })}
                  </button>
                )}
                {/* Over the ceiling, usually because an extraction filled the
                    box with a whole deck. Cutting seventy thousand characters
                    by hand in a textarea on a phone is not an instruction
                    anyone follows, so the cut is offered: the first part that
                    fits, ending where a paragraph or sentence does. The
                    button above the box puts the whole text back. */}
                {hint?.kind === "long" && (
                  <button type="button"
                    onClick={() => {
                      setReplacedNotes(notes);
                      setNotes(cutAtBoundary(notes, MAX_NOTES_CHARS));
                    }}
                    className="tap relative mt-2 block text-left text-sm underline underline-offset-4"
                    style={{ color: S.primary }}>
                    {t("upload.useFirstChars", { count: MAX_NOTES_CHARS })}
                  </button>
                )}
              </>
            )}

            {mode === "pdf" && (
              <div>
                {/* The input is the control, not an implementation detail hidden
                    behind a div. `hidden` is display:none, which takes it out of
                    the tab order, and the zone was a bare div with an onClick —
                    so the whole "upload a PDF" path, the one /pdf-to-flashcards
                    leads with, could only be walked with a mouse. `sr-only`
                    keeps it reachable and announced; the label opens the picker
                    from a click anywhere in the zone with no JS at all, and
                    carries the focus ring for whoever arrived by Tab. */}
                <input id="upload-file" ref={fileRef} type="file" multiple accept={UPLOAD_ACCEPT}
                  className="peer sr-only" onChange={(e) => {
                    void acceptFiles(e.target.files);
                    // After, because `acceptFiles` copies the list on its first
                    // line and this empties it. Cleared for the reason
                    // /settings clears its avatar picker: `change` fires only
                    // when the selection differs from the value already here,
                    // so every refusal above — too large, unsupported, too many
                    // — was followed by a second attempt at the same file doing
                    // nothing at all. Compressing a PDF and saving over it is
                    // the obvious answer to "keep it under 20 MB", and it is
                    // the one answer the picker had no way to hear.
                    e.target.value = "";
                  }} />
                <label htmlFor="upload-file"
                  className="transition-colors duration-fast ease-out block rounded-xl p-10 text-center cursor-pointer peer-focus-visible:[outline:2px_solid_var(--primary)] peer-focus-visible:[outline-offset:2px]"
                  style={{ background: S.surface, border: `2px dashed ${docFiles.length > 0 ? S.primary : S.border}` }}
                  onDragOver={(e) => e.preventDefault()}
                  onDrop={(e) => { e.preventDefault(); void acceptFiles(e.dataTransfer.files); }}>
                  {/* The same question the sentence below and the route both
                      ask — see lib/upload-file-kind.ts. `type.startsWith("image/")`
                      was a third spelling of it, and it answers yes for formats
                      the vision route will not take and no for the `image/jpg`
                      a great many phones report. */}
                  <Icon name={uploadFileKind(docFiles) === "photos" ? "image" : "doc"} size={28} weight={1.5} className="mb-3 mx-auto" style={{ color: S.muted }} />
                  {/* The count is known the moment the picker closes; the
                      size is not, because the photos are still being redrawn.
                      Saying so beats a zone that looks as empty as it did
                      before the student picked anything. */}
                  {preparing > 0 ? (
                    <>
                      <p className="font-medium" style={{ color: S.primary }}>{t("uploads.selectedPhotos", { count: preparing })}</p>
                      <p className="text-sm mt-1" style={{ color: S.muted }}>{t("common.loading")}</p>
                    </>
                  ) : docFiles.length === 1 ? (
                    <>
                      <p className="font-medium" style={{ color: S.primary }}>{docFiles[0].name}</p>
                      <p className="text-sm mt-1" style={{ color: S.muted }}>{formatFileSize(locale, docFiles[0].size)}</p>
                    </>
                  ) : docFiles.length > 1 ? (
                    <>
                      <p className="font-medium" style={{ color: S.primary }}>{t("uploads.selectedPhotos", { count: docFiles.length })}</p>
                      <p className="text-sm mt-1" style={{ color: S.muted }}>
                        {formatFileSize(locale, docFiles.reduce((sum, f) => sum + f.size, 0))}
                      </p>
                    </>
                  ) : (
                    <>
                      <p className="font-medium" style={{ color: S.text }}>{t("uploads.dropFile")}</p>
                      <p className="text-sm mt-1" style={{ color: S.muted }}>{t("uploads.browseHint")}</p>
                    </>
                  )}
                </label>
                {/* What the zone above is leaving out, named. Amber and
                    `status` like the cut-short notice: nothing failed, the
                    files it does have are about to be read — it just isn't all
                    of what was dropped, and the zone draws one file name for a
                    document however many were picked. Two lines, because the
                    two reasons have different answers: upload the other decks
                    separately, versus this screen cannot read that at all. */}
                {ignored.length > 0 && (
                  <div className="mt-4 rounded-xl px-4 py-3 text-left"
                    style={{ background: "color-mix(in srgb, #F59E0B 12%, var(--bg))", border: "1px solid #F59E0B" }}>
                    {(["extra", "kind"] as const).map((why) => {
                      const names = ignoredFor(ignored, why).map((f) => f.name);
                      if (names.length === 0) return null;
                      // A HEIC among the photos, a .hwp beside the PDF: the
                      // same way forward the refusal of one alone gives.
                      const hint = why === "kind" ? unsupportedHintFor(ignoredFor(ignored, why)) : null;
                      return (
                        <p key={why} role="status" className="text-sm" style={{ color: "#F59E0B" }}>
                          {/* The list is built with the reader's own list
                              separator, not with ", " — see lib/i18n. Each
                              sentence is handed the vars it has a place for and
                              no others: only the extra-documents line names the
                              one being read. */}
                          {why === "extra" && uploadFileKind(docFiles) === "photos"
                            ? t("uploads.ignoredExtraPhotos", {
                              names: formatList(locale, names, "conjunction"),
                              n: MAX_PHOTOS,
                            })
                            : why === "extra"
                            ? t("uploads.ignoredExtra", {
                              names: formatList(locale, names, "conjunction"),
                              kept: docFiles[0]?.name ?? "",
                            })
                            : t("uploads.ignoredKind", {
                              names: formatList(locale, names, "conjunction"),
                            })}
                          {hint && <span className="block mt-1">{t(hint)}</span>}
                        </p>
                      );
                    })}
                  </div>
                )}
                {docFiles.length > 0 && (
                  <button onClick={extractFromFiles} disabled={extracting || filesRead}
                    className="btn-glow px-5 py-2.5 mt-4 text-sm disabled:opacity-60">
                    {extracting ? t("upload.extracting")
                      : filesRead ? t("uploads.alreadyRead") : t("upload.extractText")}
                  </button>
                )}
              </div>
            )}

            {mode === "youtube" && (
              <div>
                <div className="panel p-5">
                  <label htmlFor="upload-youtube-url" className="label mb-2 block">{t("upload.youtubeLabel")}</label>
                  <input type="text" id="upload-youtube-url" value={youtubeUrl} onChange={(e) => setYoutubeUrl(e.target.value)}
                    inputMode="url"
                    {...NOT_A_SENTENCE}
                    enterKeyHint="go"
                    onKeyDown={(e) => { if (isSubmitEnter(e)) void extractFromYoutube(); }}
                    placeholder={t("upload.youtubePlaceholder")}
                    className="w-full rounded-lg px-4 py-2.5 text-sm outline-none"
                    style={{ background: S.bg, border: `1px solid ${S.border}`, color: S.text }} />
                  <p className="mt-2 text-xs" style={{ color: S.muted }}>{t("upload.youtubeHint")}</p>
                </div>
                <button onClick={extractFromYoutube} disabled={extracting || !youtubeUrl.trim()}
                  className="btn-glow px-5 py-2.5 mt-4 text-sm disabled:opacity-60">
                  {extracting ? t("upload.fetchingTranscript") : t("upload.extractText")}
                </button>
              </div>
            )}

            {/* And here on a phone, under whichever tab's input is open: the
                box, then its Generate row, then the way out for no notes. */}
            {offerAfterBox && noNotesOffer}

            {/* Amber and `status`, not red and `alert`: nothing failed and there
                is nothing to retry. It sits above the notes it is about and
                stays there until something replaces them, because the student
                will not notice the transcription stops mid-sentence until
                they've already made a pack out of it. */}
            {cutShort && (
              <div className="mt-4 rounded-xl px-4 py-3"
                style={{ background: "color-mix(in srgb, #F59E0B 12%, var(--bg))", border: "1px solid #F59E0B" }}>
                <p role="status" className="text-sm" style={{ color: "#F59E0B" }}>{t("uploads.partial")}</p>
              </div>
            )}

            {/* Read, and not worth reading. Paired with `hint` rather than
                shown on its own, so it leaves exactly when the box stops being
                too short — typing the rest in, or pasting over it, is the fix
                this sentence asks for, and a notice that outlived the fix would
                be the third sentence on this screen making a claim about a
                textarea it stopped describing. */}
            {thinExtract && tooLittleMaterial(notes) && (
              <div className="mt-4 rounded-xl px-4 py-3"
                style={{ background: "color-mix(in srgb, #F59E0B 12%, var(--bg))", border: "1px solid #F59E0B" }}>
                <p role="status" className="text-sm" style={{ color: "#F59E0B" }}>{t("uploads.tooLittleText")}</p>
              </div>
            )}

            {/* Two boxes off one sentence, and which one it lands in is the
                whole point. A spent quota is the same amber `status` the
                truncated transcript above uses, for the same reason stated
                there: nothing failed and there is nothing to retry. It used to
                be red, with `role="alert"` on the sentence and the checkout
                buttons nested underneath — so the one moment in the app where
                somebody is being asked to pay arrived styled as a crash, and a
                screen reader announced the offer as a failure.

                `setError` above is what keeps the two apart: `quota` is only ever
                set by the same call that wrote the words, so the amber box
                cannot outlive the sentence that earned it. */}
            {/* Where the wall was, once the plan read says it was paid for
                from here — lib/paid-return.ts. Only the plans this app can
                name; any other paid plan still loses the wall, silently. */}
            {nowPaid && !error && (
              <p role="status" className="mt-4 text-sm font-medium" style={{ color: S.primary }}>
                {t("upload.nowPaidGenerate", {
                  plan: { pro: t("landing.pricing.proName"), max: t("landing.pricing.maxName") }[nowPaid],
                })}
              </p>
            )}
            {!wallAtTop && freeWall}
            {error && !quota && (
              <div className="mt-4 rounded-xl px-4 py-3"
                style={{ background: "color-mix(in srgb, #F87171 10%, var(--bg))", border: "1px solid color-mix(in srgb, #F87171 35%, var(--bg))" }}>
                <p role="alert" className="text-sm" style={{ color: "#F87171" }}>{error}</p>
              </div>
            )}
            {/* Under the alert and outside its red box: the failure has been
                said, and this is the part that is not one. Drawn only when
                the health route itself answered "down" — a check that could
                not be read leaves the screen as it was. */}
            {aiDown && (
              <AiDownNote className="mt-3" text={t("errors.aiDownNote")}>
                <Link href="/review" className="inline-block py-1 font-medium underline underline-offset-2"
                  style={{ color: S.primary }}>
                  {t("review.dailyReview")}
                </Link>
              </AiDownNote>
            )}

            {/* The one line on this screen that says what is being read, and
                it is drawn from the file rather than from the tab. The tab is
                `mode === "pdf"` whatever is in it, so this used to read
                "Reading your PDF…" over a .pptx, and over photos it said that
                *while* the zone above said "Reading your photos" — two
                sentences about one upload, disagreeing. See
                lib/upload-file-kind.ts. */}
            {startingLine}
            {extracting && (
              <div className="mt-6 flex items-center gap-3">
                <div className="h-5 w-5 animate-spin rounded-full border-2 border-t-transparent"
                  style={{ borderColor: S.primary, borderTopColor: "transparent" }} />
                <p className="text-sm" style={{ color: S.muted }}>
                  {mode === "youtube" ? t("upload.fetchingYoutube") : t(readingStatusKey(docFiles))}
                </p>
              </div>
            )}
          </>
        )}

        {/* ── Results (also renders live while streaming) ──────────── */}
        {(hasContent || streaming) && (
          <>
            {/* One h1 in every state of this screen. The form's is not drawn
                here, and the ready banner's heading is this branch's once the
                pack is saved; until then (still arriving, or not saved) the
                page keeps the name it opened with, for a heading list to
                find. Not drawn: the pack's title is the big line below. */}
            {!packReady && <h1 className="sr-only">{t("upload.heading")}</h1>}
            {/* Live streaming banner — cards appear underneath as the AI writes them */}
            {streaming && (
              <div className="mb-8 flex items-center gap-3 rounded-xl px-4 py-3.5"
                style={{ background: "color-mix(in srgb, var(--primary) 10%, var(--bg))", border: `1px solid ${S.primary}` }}>
                <div className="h-4 w-4 shrink-0 animate-spin rounded-full border-2 border-t-transparent"
                  style={{ borderColor: S.primary, borderTopColor: "transparent" }} />
                <div className="flex-1 min-w-0">
                  {/* `status` on the phase and not on the counts under it:
                      said once when the run moves on to the next kind, where
                      the counts would be read out again at every card. */}
                  <p role="status" className="text-sm font-semibold" style={{ color: S.text }}>
                    {/* The latest kind to arrive, in the stream contract's
                        order (title, steps, cards, concepts), so the concepts
                        written after the cards are not called flashcards. */}
                    {keyConcepts.length > 0
                      ? t("upload.streamConcepts")
                      : flashcards.length > 0
                        ? t("upload.streamCards")
                        : studyGuide.length > 0
                          ? t("upload.streamGuide")
                          : runIsTopic
                            ? t("growth.try.stepTopic")
                            : t("upload.streamReading")}
                  </p>
                  <p className="label tnum mt-0.5">
                    {t("upload.streamCounts", {
                      steps: studyGuide.length,
                      concepts: keyConcepts.length,
                      cards: flashcards.length,
                    })}
                  </p>
                </div>
              </div>
            )}

            {/* Celebration banner */}
            {saved && packId && !streaming && (
              <div className="mb-8 rounded-xl p-5"
                style={{ background: "color-mix(in srgb, var(--primary) 14%, var(--bg))", border: `1px solid ${S.primary}` }}>
                {/* Where the focus arrives (see `readyHeading` above), which
                    is what `tabIndex` is for. `scroll-mt` so the scroll that
                    brings a keyboard back to it shows the page from its top,
                    nav included. */}
                <h1 ref={readyHeading} tabIndex={-1}
                  className="font-display scroll-mt-28 text-lg font-semibold" style={{ color: S.text }}>
                  {t("upload.readyTitle")}
                </h1>
                <p className="tnum mt-1 mb-5 text-sm" style={{ color: S.prose }}>
                  <span style={{ color: S.primary }}>{t("upload.readyCards", { count: flashcards.length })}</span>
                  {" · "}
                  <span style={{ color: S.primary }}>{t("upload.readySteps", { count: studyGuide.length })}</span>
                  {" · "}
                  <span style={{ color: S.primary }}>{t("upload.readyConcepts", { count: keyConcepts.length })}</span>
                </p>

                {/* Under the counts, not over the buttons: the pack is still
                    the thing they came for and "Start studying" stays the
                    loudest control on the screen. The number is PLAN_CARDS's
                    because the generator's own instruction is, word for word,
                    "build exactly ${target} flashcards" with target =
                    cardTarget(plan) — so this is what the same notes on Pro
                    would have produced, not an estimate of it. */}
                {/* The first pack gets the return statement instead of a
                    price. Nothing on this screen said the cards come back —
                    the two buttons below say "Start studying" and "Take a
                    quiz", the exam field offers a countdown, and the only
                    sentence about the future was the downgrade. A student who
                    finishes these 25 cards is shown a price at the end of the
                    session anyway (the summary's ProOffer), so this is not the
                    app's last chance to make the offer; it is its only chance
                    to say what studying buys them tomorrow. */}
                {firstFreePack && (
                  <p className="mb-5 max-w-[var(--measure)] text-sm" style={{ color: S.prose }}>
                    {t("upload.firstPackReturns")}
                  </p>
                )}
                {offersUpgrade && !firstFreePack && (
                  <div className="mb-5 max-w-[var(--measure)]">
                  <p className="text-sm" style={{ color: S.prose }}>
                    {/* No sentence here about the account's first pack,
                        because there is none this branch can say and still be
                        telling the truth.
                        "That was your first pack, built at full Pro size" used
                        to live here, keyed off `usage.used === 2`. It read as
                        a fact about the account and it is not one: `usage` is
                        the CALENDAR-MONTH meter (lib/usage-month.ts, reset at
                        midnight UTC on the 1st) against a 3-pack free quota,
                        while the oversized pack is a LIFETIME event — it is
                        `isFirstFreePack` in lib/rate-limit.ts, which fires on
                        `count === 0` generate rows ever. So the second pack of
                        every month matched, and a student in their third month
                        read "that was your first pack" above a Buy button,
                        about a pack of 10 they had just watched come out. The
                        sentence went rather than ship wrong. The page does
                        hold the lifetime signal now — `firstEverPack`, off the
                        route's `X-First-Pack` header — but this branch is the
                        one it is false on, so there is still nothing true to
                        say here about a first pack. */}
                    {/* Only about a deck the generator stopped at the free
                        ceiling, built from notes (lib/upload-offer-truth.ts).
                        Six cards from thin notes were not cut, and a topic has
                        no notes: under those, the line that is true of every
                        free account. */}
                    {claimsCut ? t("upload.proWouldMake", { count: PLAN_CARDS.pro }) : t("home.planBannerSub")}{" "}
                    <CheckoutLink plan="pro" userId={userId} email={userEmail} surface={SURFACE}
                      className="relative tap underline underline-offset-4"
                      style={{ color: S.primary }}>
                      {/* The first payment, not the recurring one. The discount
                          is already on the URL this link opens, and a price
                          that drops on the next screen buys nothing but
                          suspicion. What arrives in month two is the line
                          underneath, which is where a second number belongs. */}
                      {firstPayment ? t("common.upgradeProFirst", { first: firstPayment }) : t("common.upgradePro")}
                    </CheckoutLink>
                  </p>
                  {/* The rest of M3. This was the last checkout entry point in
                      the app with no refund promise and no processor name
                      anywhere on the screen — and of all of them it is the one
                      reached by someone least likely to have seen /upgrade,
                      because they came here to make a pack and have been on
                      exactly two screens since signing up. Nothing new is
                      promised: every sentence in the block is one the pricing
                      page already makes, from the same keys. */}
                  {/* The year, under the month — the line every other in-app
                      offer draws (components/YearlyAlt.tsx). `mt-5` because
                      the monthly link's `.tap` reaches 6px down out of the
                      sentence and this one reaches 8px up; the capture-phase
                      `stashAtCheckout` above keeps the draft for its href as
                      it does for the month's. */}
                  <YearlyAlt surface={SURFACE} userId={userId} email={userEmail}
                    className="mt-5 relative tap tap-tall-under block w-fit text-sm underline underline-offset-4" />
                  <CheckoutTrust className="mt-2" plan="pro" />
                  </div>
                )}

                <div className="flex gap-3 flex-wrap">
                  {/* Straight into the cards, not onto the pack's overview
                      screen with a Study button on it — see app/pack/[id],
                      which deals the deck on mount for `study=1` and drops the
                      parameter afterwards. The overview is where somebody
                      returning to a pack lands; the person who just watched
                      this one being written already knows what is in it. */}
                  <Link ref={startStudying} href={`/pack/${packId}?study=1`}
                    className="btn-glow px-5 py-2.5 text-sm">
                    {t("pack.startStudying")}
                  </Link>
                  <Link href={`/quiz/${packId}`}
                    className="btn-ghost px-5 py-2.5 text-sm">
                    {t("upload.takeQuiz")}
                  </Link>
                </div>

                {/* Beside the buttons, not in front of them: the pack is built
                    and studying it is still the next thing to do. But this is
                    the one moment the app knows a pack exists and has the
                    student's attention — until now the only way to set a date
                    was to scroll past the study guide, the concepts and the
                    whole deck on the pack page, which is why the countdown,
                    the plan and the reminder email were features almost nobody
                    switched on.

                    Empty by default, saved on its own button, and gone once
                    it lands. If they answered the question at onboarding the
                    effect above has already written that answer and this shows
                    it saved rather than asking a second time. */}
                {examSaved ? (
                  <p role="status" className="mt-5 text-sm" style={{ color: S.prose }}>
                    {t("upload.examSaved")}
                  </p>
                ) : (
                  <div className="mt-5">
                    <label htmlFor="upload-exam" className="label mb-2 block">
                      {t("upload.examPrompt")}
                    </label>
                    <div className="flex flex-wrap gap-2">
                      {/* `min` for the same reason saveExamIntent refuses a
                          past day: studyPlanDays counts backwards from this,
                          and a date behind today is not a deadline. */}
                      <input id="upload-exam" type="date" value={examInput}
                        min={localDateKey()}
                        onChange={(e) => { setExamInput(e.target.value); setExamFailed(false); }}
                        className="rounded-lg px-3 py-2 text-sm outline-none"
                        style={{ background: S.bg, border: `1px solid ${S.border}`, color: S.text }} />
                      <button type="button" onClick={() => void saveExam(examInput)}
                        disabled={!examInput}
                        className="btn-ghost px-4 py-2 text-sm disabled:opacity-60">
                        {t("common.save")}
                      </button>
                    </div>
                    {/* `alert`, like the failed-edit panel below: the date is
                        on screen and nowhere else, and a student who reads
                        "saved" that isn't loses the countdown on reload. */}
                    {examFailed && (
                      <p role="alert" className="mt-2 text-sm" style={{ color: "#F87171" }}>
                        {t("upload.examDateFailed")}
                      </p>
                    )}
                  </div>
                )}
              </div>
            )}

            {/* Cut-short notice. Amber and `status` for the same reason the
                one over the notes box is: nothing failed, the pack below is
                real and saved, it just isn't all of one. Under the celebration
                rather than over it, because "here's your pack" is still the
                first thing to say. Waits for the stream to end so it doesn't
                appear beside a spinner still claiming to be writing. */}
            {truncated && !streaming && (
              <div className="mb-8 rounded-xl px-4 py-3"
                style={{ background: "color-mix(in srgb, #F59E0B 12%, var(--bg))", border: "1px solid #F59E0B" }}>
                <p role="status" className="text-sm" style={{ color: "#F59E0B" }}>
                  {t("upload.noticeTruncated")}
                </p>
              </div>
            )}

            {/* Not-saved warning — visible in the results view so a failed
                save is never silent. One tap retries the insert. Hidden while
                streaming (the pack only saves once generation finishes).

                Two failures end here and they are not the same one. A pack
                that generated and didn't save wants its save pressed again. A
                pack whose stream died halfway wants the generation pressed
                again — and until this it could not be, because the input view
                is hidden the moment there are cards on screen and the only
                control left clears the notes. */}
            {!saved && !streaming && (
              <div className="mb-8 rounded-xl px-4 py-3.5" style={{ background: "color-mix(in srgb, #F87171 12%, var(--bg))", border: "1px solid #F87171" }}>
                <div className="flex items-start gap-3">
                  <div className="flex-1">
                    <p className="text-sm font-semibold" style={{ color: "#F87171" }}>
                      {genFailed ? t("upload.genStoppedTitle") : t("upload.notSavedTitle")}
                    </p>
                    <p className="mt-1 max-w-[var(--measure)] text-sm" style={{ color: S.prose }}>
                      {/* A pack put back after a reload has no sentence of
                          its own, so it gets the one its title goes with. And
                          the wall raised on arrival (`wallAtTop`) is about the
                          form this pack is covering, not about the pack. */}
                      {(quota && wallAtTop ? null : error)
                        ?? (genFailed ? t("upload.genStoppedBody") : t("upload.notSavedBody"))}
                    </p>
                    {/* Both buttons are drawn 28px tall (`text-xs`, `py-1.5`)
                        and grow the region a tap lands on instead, so the
                        panel keeps its shape: the save button `.tap-tall`, 12px
                        each way, which reaches the sentence above (`mt-3`) and
                        stays inside the panel's 14px padding below. The
                        second is painted later, so where the row is too narrow
                        for both (Sinhala at 320) it would take the whole of an
                        8px gap and some of the save button's own box: 36.
                        So the rows sit 16px apart (`gap-y-4`, the wall's fix
                        in components/UpgradePrompt.tsx), and the second button
                        grows 8px up and 16px down (`.tap-tall-under`): the
                        save button keeps 46 and the second answers 50 (49 and
                        52 measured, the borders adding a little). That is the
                        one case where anything moves: the second button sits
                        8px lower. Side by side the gap is still 8.
                        tests/pay-path-thumb adds these up. */}
                    <div className="mt-3 flex flex-wrap gap-x-2 gap-y-4">
                      {/* Save first, in reading order and in tab order: the
                          cards below cost a month's generation and the other
                          button replaces them.

                          After a stopped stream it says what it keeps. Nothing
                          was saved to retry, and "Retry save" over half a pack
                          read as the fix for the wrong failure. */}
                      <button onClick={retrySave} disabled={retrying}
                        className="btn-glow relative tap tap-tall px-3 py-1.5 text-xs disabled:opacity-60">
                        {retrying
                          ? t("common.saving")
                          : genFailed
                            ? flashcards.length > 0
                              ? t("upload.keepCards", { count: flashcards.length })
                              : t("upload.keepPartial")
                            : t("upload.retrySave")}
                      </button>
                      {genFailed && (
                        <button
                          onClick={() => {
                            // Asks once, like "New pack" — this throws away a
                            // pack that exists here and nowhere else. The
                            // question is the same one, so it is the same
                            // sentence.
                            if (!confirmRegen) { setConfirmRegen(true); return; }
                            void handleGenerate();
                          }}
                          disabled={starting || retrying || !(topicOpen ? topicFits(topic) : canGenerate(notes))}
                          className="btn-ghost relative tap tap-tall-under px-3 py-1.5 text-xs disabled:opacity-60">
                          {confirmRegen ? t("upload.newPackConfirm") : t("common.retry")}
                        </button>
                      )}
                    </div>
                    {startingLine}
                  </div>
                </div>
              </div>
            )}

            {/* The edit that didn't land. Red and `alert`, unlike the two amber
                notices above, because something the student typed is on screen
                and nowhere else — and unlike everything else on this page there
                is no second Save button behind it to press again.

                Its own panel rather than a line in the one above: that one is
                about a pack with no row at all, and this only ever happens to a
                pack that has one. They can't both be true, and the sentences
                are opposites.

                The retry sends whatever is on screen now, not what was on
                screen when it failed — `saveEdits` reads the same ref the
                autosave and the flush do, so a student who fixed the card
                *and* the connection saves the fixed one. Not single-flighted:
                two presses send the same payload to the same row, and dropping
                the second press of a button somebody pressed twice because the
                first looked like nothing happened is the bug this panel is
                here to stop. */}
            {editFailed && (
              <div className="mb-8 rounded-xl px-4 py-3"
                style={{ background: "color-mix(in srgb, #F87171 12%, var(--bg))", border: "1px solid #F87171" }}>
                <p role="alert" className="text-sm" style={{ color: "#F87171" }}>
                  {t("upload.editSaveFailed")}
                </p>
                <button onClick={saveEdits}
                  className="btn-glow px-3 py-1.5 mt-3 text-xs">
                  {t("upload.retrySave")}
                </button>
              </div>
            )}

            <div className="mb-8 flex items-center justify-between gap-4">
              <div className="min-w-0 flex-1">
                <input value={title} onChange={(e) => setTitle(e.target.value)} onBlur={saveEdits} aria-label={t("common.packTitle")}
                  className="field-display font-display text-3xl sm:text-4xl font-bold bg-transparent border-none outline-none w-full"
                  style={{ color: S.text }} />
              </div>
              {/* Not while a pack is still streaming in. Pressed then, it
                  cleared a screen the run went on painting into, and the run's
                  save handed that half-cleared screen a row to autosave over —
                  see lib/upload-autosave.ts. There is nothing to start over
                  from until the pack has landed. */}
              {!streaming && (
              <button
                onClick={() => {
                  // Everything on this screen is also in the library, except
                  // when the insert failed — then the pack exists here and
                  // nowhere else, has already cost a month’s quota, and this
                  // button is the one control that erases it without asking.
                  // So it asks, once, the way every other destructive button in
                  // the app does. A saved pack has nothing to warn about.
                  if (asking && !confirmNew) { setConfirmNew(true); return; }
                  setConfirmNew(false);
                  runSeq.current++;
                  // Thrown away on purpose, so not offered again after a reload.
                  clearUnsavedPack(unsaved.current?.uid ?? userId);
                  unsaved.current = null;
                  setNowPaid(null);
                  setStudyGuide([]); setKeyConcepts([]); setFlashcards([]); setNotes(""); setSaved(false); setYoutubeUrl(""); setDocFiles([]); setPackId(null); setEditFailed(false);
                  // Back to the notes box, which is where every pack starts —
                  // or to the subject that arrived behind a pack put back.
                  const box = topicBoxAfterNewPack(topicBehindPack.current);
                  topicBehindPack.current = null;
                  setTopic(box.topic); setTopicOpen(box.open);
                  // An empty form, kept as it is typed from here on.
                  setRestoredForm(null); draftSpent.current = false; clearUploadDraft(userId);
                }}
                className="btn-ghost px-4 py-2 text-sm shrink-0">
                {asking && confirmNew ? t("upload.newPackConfirm") : t("dashboard.newPack")}
              </button>
              )}
            </div>

            <section className="mb-10">
              <h2 className="font-display text-2xl sm:text-3xl font-semibold mb-4">{t("upload.stepByStepHeading")}</h2>
              <div className="rows" style={{ borderTop: `1px solid ${S.border}`, borderBottom: `1px solid ${S.border}` }}>
                {studyGuide.map((step, i) => (
                  <div key={i} className="py-4" {...{ [HOLD_ATTR]: HOLD_ROW }}>
                    {editingStep === i ? (
                      <div className="space-y-2">
                        <input value={step.heading} aria-label={t("common.stepHeading")}
                          onChange={(e) => { const u = [...studyGuide]; u[i] = { ...u[i], heading: e.target.value }; setStudyGuide(u); }}
                          className="w-full font-semibold bg-transparent outline-none pb-1"
                          style={{ color: S.text, borderBottom: `1px solid ${S.primary}` }} />
                        <textarea value={step.content} aria-label={t("common.stepContent")}
                          onChange={(e) => { const u = [...studyGuide]; u[i] = { ...u[i], content: e.target.value }; setStudyGuide(u); }}
                          className="w-full text-sm bg-transparent rounded-lg p-2 outline-none resize-none"
                          style={{ color: S.muted, border: `1px solid ${S.border}` }} rows={3} />
                        <button onClick={() => { setEditingStep(null); saveEdits(); }}
                          className="btn-glow px-3 py-1.5 text-xs"
                          >{t("upload.save")}</button>
                      </div>
                    ) : (
                      // A real <button>, not a clickable <div>: this is the only
                      // way to edit a generated step, and a div gets no keyboard
                      // focus, no Enter/Space, and no role for a screen reader.
                      // Children are <span className="block"> because <p> is not
                      // valid content inside a button.
                      <button type="button" onClick={() => setEditingStep(i)} className="w-full text-left cursor-pointer">
                        <span className="label mono block" style={{ color: S.muted }}>{t("upload.stepLabel", { n: step.step })}</span>
                        <span className="block text-lg font-semibold mt-1" style={{ color: S.text }}><ModelProse text={step.heading} /></span>
                        <span className="block mt-1 max-w-[var(--measure)] text-sm leading-relaxed" style={{ color: S.prose }}><ModelProse text={step.content} /></span>
                        <span className="label block mt-2">{t("upload.clickToEdit")}</span>
                      </button>
                    )}
                  </div>
                ))}
              </div>
            </section>

            {/* Each of the two sections below comes in with its first row while
                a pack is being written. Drawn from the start, their headings
                sat over empty boxes and were pushed down the screen by every
                step that arrived above them: a layout shift of 0.12 on every
                Generate, measured at 390×844. A finished pack draws both,
                whatever they hold. */}
            {(!streaming || keyConcepts.length > 0) && (
              <section className="mb-10">
                <h2 className="font-display text-2xl sm:text-3xl font-semibold mb-4">{t("upload.keyConceptsHeading")}</h2>
                <div className="rows" style={{ borderTop: `1px solid ${S.border}`, borderBottom: `1px solid ${S.border}` }}>
                  {keyConcepts.map((concept, i) => (
                    <div key={i} className="py-3" {...{ [HOLD_ATTR]: HOLD_ROW }}>
                      {editingConcept === i ? (
                        <div className="space-y-2">
                          <input value={concept.term} aria-label={t("common.conceptTerm")}
                            onChange={(e) => { const u = [...keyConcepts]; u[i] = { ...u[i], term: e.target.value }; setKeyConcepts(u); }}
                            className="w-full font-semibold bg-transparent outline-none pb-1"
                            style={{ color: S.text, borderBottom: `1px solid ${S.primary}` }} />
                          <textarea value={concept.definition} aria-label={t("common.conceptDefinition")}
                            onChange={(e) => { const u = [...keyConcepts]; u[i] = { ...u[i], definition: e.target.value }; setKeyConcepts(u); }}
                            className="w-full text-sm bg-transparent rounded-lg p-2 outline-none resize-none"
                            style={{ color: S.muted, border: `1px solid ${S.border}` }} rows={2} />
                          <button onClick={() => { setEditingConcept(null); saveEdits(); }}
                            className="btn-glow px-3 py-1.5 text-xs"
                            >{t("upload.save")}</button>
                        </div>
                      ) : (
                        <button type="button" onClick={() => setEditingConcept(i)} className="w-full text-left cursor-pointer">
                          <span className="block font-semibold" style={{ color: S.text }}><ModelProse text={concept.term} /></span>
                          <span className="block mt-1 max-w-[var(--measure)] text-sm leading-relaxed" style={{ color: S.prose }}><ModelProse text={concept.definition} /></span>
                          <span className="label block mt-2">{t("upload.clickToEdit")}</span>
                        </button>
                      )}
                    </div>
                  ))}
                </div>
              </section>
            )}

            {(!streaming || flashcards.length > 0) && (
              <section ref={cardsRef} className="scroll-mt-4">
                <h2 className="font-display text-2xl sm:text-3xl font-semibold mb-4">{t("upload.flashcardsHeading")}</h2>
                <div className="rows" style={{ borderTop: `1px solid ${S.border}`, borderBottom: `1px solid ${S.border}` }}>
                  {flashcards.map((card, i) => (
                    <div key={i} className="py-3" {...{ [HOLD_ATTR]: HOLD_CARD }}>
                      {editingCard === i ? (
                        <div className="space-y-2">
                          <textarea value={card.question} aria-label={t("upload.question")}
                            onChange={(e) => { const u = [...flashcards]; u[i] = { ...u[i], question: e.target.value }; setFlashcards(u); }}
                            placeholder={t("upload.question")}
                            className="w-full text-sm font-medium bg-transparent rounded-lg p-2 outline-none resize-none"
                            style={{ color: S.text, border: `1px solid ${S.border}` }} rows={2} />
                          <textarea value={card.answer} aria-label={t("upload.answer")}
                            onChange={(e) => { const u = [...flashcards]; u[i] = { ...u[i], answer: e.target.value }; setFlashcards(u); }}
                            placeholder={t("upload.answer")}
                            className="w-full text-sm bg-transparent rounded-lg p-2 outline-none resize-none"
                            style={{ color: S.muted, border: `1px solid ${S.border}` }} rows={2} />
                          <button onClick={() => { setEditingCard(null); saveEdits(); }}
                            className="btn-glow px-3 py-1.5 text-xs"
                            >{t("upload.save")}</button>
                        </div>
                      ) : (
                        <button type="button" onClick={() => setEditingCard(i)} className="w-full text-left cursor-pointer">
                          <span className="label block mb-1" style={{ color: S.primary }}>{t("upload.question")}</span>
                          <span className="block max-w-[var(--measure)] text-sm font-medium" style={{ color: S.text }}><ModelProse text={card.question} /></span>
                          <span className="label block mt-3 mb-1" style={{ color: S.primary }}>{t("upload.answer")}</span>
                          <span className="block max-w-[var(--measure)] text-sm leading-relaxed" style={{ color: S.prose }}><ModelProse text={card.answer} /></span>
                          <span className="label block mt-2">{t("upload.clickToEdit")}</span>
                        </button>
                      )}
                    </div>
                  ))}
                </div>
              </section>
            )}

            {/* Bottom CTA. On the screen wherever the student has scrolled
                once the pack is saved — they have just watched it being
                written, and by then they are reading cards three to five
                screens below the ready banner's own button. Measured at
                390×844 before this: on screen never, in either stream order,
                unless they went looking. See components/StartStudyingBar.tsx.
                `packId` is set by the save and nothing else, so a pack that
                did not save never offers to study it. */}
            {packId && !streaming && (
              <StartStudyingBar href={`/pack/${packId}?study=1`} label={t("pack.startStudying")} twin={startStudying} />
            )}
          </>
        )}
      </main>
    </div>
  );
}
