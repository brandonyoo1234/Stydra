"use client";

import Link from "next/link";
import { useState, useRef, useEffect } from "react";
import { getAuthHeaders, supabase } from "@/lib/supabase";
import { readProfile } from "@/lib/profile";
import { UpgradePrompt } from "@/components/UpgradePrompt";
import { S } from "@/lib/theme-tokens";
import { NavLogo } from "@/components/NavLogo";
import { useI18n } from "@/app/language-provider";
import { readApi, apiErrorMessage } from "@/lib/api-response";
import { UserFacingError, userMessage } from "@/lib/user-error";
import { fetchWithDeadline, UPLOAD_DEADLINE_MS } from "@/lib/fetch-deadline";
import { useLeaveSignal } from "@/lib/leave-signal";
import { useSingleFlight } from "@/lib/single-flight";
import { useLatestRun } from "@/lib/latest-run";
import { imageFormats, readImagePayload } from "@/lib/image-mime";
import { base64Bytes, formatMb, overImageBudget } from "@/lib/upload-limits";
import { lineAsProse } from "@/lib/markdown-inline";
import { replyLines } from "@/lib/reply-lines";
import { solveHintText } from "@/lib/solve-hint-text";
import { parseSolveHint } from "@/lib/solve-hint";
import { PartialAnswer } from "@/components/PartialAnswer";
import { readAllowance, spendOne, type Allowance } from "@/lib/usage-month";
import { fileDataUrl, redrawDataUrl } from "@/lib/photo-downscale";
import { listenForFiles, takesPagePhoto } from "@/lib/file-drop";
import { PLAN_SOLVE_QUOTA } from "@/lib/plan";
import { canTryAnother, liftsSolveWall, solveWall, solveWallOnArrival, solveWallSentence } from "@/lib/solve-wall";
import { usePlanRefresh } from "@/lib/use-plan-refresh";
import UsageMeter from "@/components/UsageMeter";
import { useFocusOnArrival } from "@/lib/focus-on-arrival";
import { clearSolve, readSolve, saveSolve } from "@/lib/solve-store";
import { Icon } from "@/components/Icon";
import { SolveToPack } from "@/components/SolveToPack";
import { isAiOutageCode, useAiDown } from "@/lib/use-ai-health";
import { AiDownNote } from "@/components/AiDownNote";
import dynamic from "next/dynamic";
import { replyBoard, type ReplyBoard } from "@/lib/reply-board";

// The solution's whiteboard (w67). Only fetched once a solution carries one,
// so this screen's own chunk does not grow by the renderer.
const TutorBoard = dynamic(() => import("@/components/TutorBoard"), { ssr: false });

const TINT = "color-mix(in srgb, var(--primary) 10%, transparent)";
const TINT_BORDER = "color-mix(in srgb, var(--primary) 35%, transparent)";

/**
 * A model's own words, as the student should read them.
 *
 * `renderText` below draws the worked solution a line at a time through
 * `stripEmphasis` — see lib/markdown-inline.ts for why deleting an asterisk
 * and unwrapping a pair of them are not the same operation on this screen. The
 * hint, the subject chip and the one-line restatement of the problem were
 * printed exactly as the model wrote them, and they come out of the same
 * reply as the solution does: /api/solve asks one model for
 * `SUBJECT: … PROBLEM: … HINT: …` and a second for the working. A model told
 * to emit those labels reaches for markdown often enough that lib/solve-hint.ts
 * has to match `**HINT:**` as one — so the text *after* the label arrives
 * decorated just as often. The student then read `**Think about which forces
 * act along the incline**`, stars and all, three inches above a solution whose
 * identical decoration had been unwrapped.
 *
 * Line at a time, which is what every other hand-drawn renderer in this app
 * does. A marker wraps text within a line; letting a pair match across a line
 * break would unwrap an unclosed star at the end of a cut-off answer
 * (components/PartialAnswer.tsx) against an unrelated one three lines down and
 * delete both.
 *
 * `lineAsProse` rather than `stripEmphasis` alone: the hint is a sentence, and
 * in Korean or Japanese its bolded word has a particle against the closing
 * marker, which `stripEmphasis` leaves on purpose. A `###` in front of the
 * line and a `---` under it are read the way `renderText` reads them.
 *
 * This draws the subject chip and the problem line, which are a line each.
 * The hint can hold a table or a fenced block, which a line on its own cannot
 * know it is part of: it goes through `solveHintText` (lib/solve-hint-text.ts).
 */
function plain(text: string): string {
  return text.split("\n").map((line) => lineAsProse(line)).join("\n");
}

/**
 * The photo to send, and the media type it actually is.
 *
 * Both halves come from lib/photo-downscale.ts and lib/image-mime.ts now, and
 * this screen is where the first of those was written: it redrew every photo
 * through a canvas at 1600px, and /try and /upload — the two screens a bought
 * click actually lands on — did not. One redraw, one number, three screens.
 *
 * What is new here is the last resort becoming a comparison rather than an
 * error path. The canvas answers a *request* for a format, not an instruction
 * (see lib/image-mime.ts for what that cost), and a lossless re-encode of a
 * 900 KB PNG screenshot at 1600px is five megabytes of PNG — heavier than the
 * file it replaced, over the cap, and answered with a sentence telling the
 * student to crop a photo that was never too big. So the redraw has to win on
 * its merits: if it came out bigger than what they picked, what they picked is
 * what goes.
 */
async function prepareImage(file: File): Promise<{ base64: string; mimeType: string }> {
  const redrawn = readImagePayload(await redrawDataUrl(file));
  // `file.size` is the original's bytes and `base64Bytes` is the redraw's, so
  // the two are comparable without reading the file at all in the ordinary
  // case — which is every phone photograph.
  if (redrawn && base64Bytes(redrawn.base64) <= file.size) return redrawn;

  // Reached by a file the browser could not decode, and by one the redraw made
  // worse. Passed through as whatever it says it is: this used to label every
  // one of them image/jpeg, so a format the browser couldn't even decode went
  // to the API claiming to be a photo — spending a round trip to earn an error
  // about our upstream instead of a sentence about the file.
  const raw = readImagePayload(await fileDataUrl(file));
  if (raw && (!redrawn || base64Bytes(raw.base64) < base64Bytes(redrawn.base64))) return raw;
  if (redrawn) return redrawn;
  throw new Error("Could not read image file");
}


/**
 * The worked solution, a line at a time.
 *
 * `clean` was this function's own two-line stripper, and on the one screen in
 * the app that exists to show working it deleted every asterisk it was given —
 * so a step reading `3 * (x + 2) = 15` was drawn as `3  (x + 2) = 15`. See
 * lib/markdown-inline.ts: an asterisk is a marker only when it marks something,
 * and every other one is the student's arithmetic.
 *
 * Every line's words come through `proseLine` from the same file: that unwrap,
 * and then the marks a model leaves that are never arithmetic. Backticks around
 * `x = 2`, a `> ` in front of a note, and the bold in `**정답**은`, which has a
 * particle against its closing marker in every Korean and Japanese reply.
 *
 * What each line is (a heading, a bullet, a line of a fenced code block) is
 * decided by `replyLines` in lib/reply-lines.ts, which the tutor shares.
 */
/** The device's own monospace: code in a reply is not worth a font download. */
const CODE_FACE = "ui-monospace, SFMono-Regular, Menlo, Consolas, monospace";

function renderText(content: string) {
  return (
    <div className="space-y-1.5">
      {replyLines(content).map((line, j) => {
        switch (line.kind) {
          // A rule between two steps, a code fence, a lone quote mark: none of
          // them says anything, and each was once a line of marks in the working.
          case "space":
            return <div key={j} className="h-1" />;
          // What a fenced block held, as written: the indentation is the
          // program's, `# comment` is a comment and not a heading, and a long
          // line breaks inside the screen instead of widening it.
          case "code":
            return <p key={j} dir="ltr" className="max-w-full text-sm leading-relaxed whitespace-pre-wrap [overflow-wrap:anywhere]" style={{ color: S.prose, fontFamily: CODE_FACE }}>{line.text}</p>;
          // `### Step 1` and `#### Check` were printed with their hashes: this
          // knew one and two. Anything deeper draws like the second.
          case "heading":
            return line.level === 1
              ? <p key={j} className="font-bold text-sm mt-2" style={{ color: S.primary }}>{line.text}</p>
              : <p key={j} className="font-semibold text-sm mt-2" style={{ color: S.accent }}>{line.text}</p>;
          case "numbered":
            return <p key={j} className="text-base pl-2 mt-1 leading-relaxed" style={{ color: S.prose }}>{line.text}</p>;
          case "bullet":
            return <p key={j} className="text-base pl-2 leading-relaxed" style={{ color: S.prose }}>• {line.text}</p>;
          case "strong":
            return <p key={j} className="font-semibold text-sm mt-1" style={{ color: S.primary }}>{line.text}</p>;
          default:
            return <p key={j} className="max-w-[var(--measure)] text-base leading-relaxed" style={{ color: S.prose }}>{line.text}</p>;
        }
      })}
    </div>
  );
}

export default function SolvePage() {
  const leaveSignal = useLeaveSignal();
  // Which analysis this screen is waiting for. The photo can be taken away
  // while its analysis is still out — Clear sits beside the spinner for the
  // whole minute the two model calls take — and a run that has been withdrawn
  // must land silently rather than put the answer to a question the student
  // took back on the screen they took it back on. See lib/latest-run.ts.
  const { start: startRun, abandon: abandonRun } = useLatestRun();
  const { locale, t } = useI18n();
  const [image, setImage] = useState<string | null>(null);
  const [mimeType, setMimeType] = useState<string>("image/jpeg");
  const [loading, setLoading] = useState(false);
  const [hint, setHint] = useState<string | null>(null);
  const [solution, setSolution] = useState<string | null>(null);
  // Two, because the route sends two: the hint and the solution are separate
  // calls against separate ceilings, shown in separate places.
  const [hintTruncated, setHintTruncated] = useState(false);
  const [solutionTruncated, setSolutionTruncated] = useState(false);
  const [showSolution, setShowSolution] = useState(false);
  // The solution's whiteboard: drawn at the top of the revealed solution, kept in memory only.
  const [board, setBoard] = useState<ReplyBoard>({});
  const [error, setErrorText] = useState<string | null>(null);
  const [subject, setSubject] = useState<string | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  // Set only when the solve quota is what failed, so the error banner can offer
  // the upgrade the message talks about ("Pro gives you 40 solves a month").
  // Free users used to be told about Pro on a screen with nothing to click.
  const [upsell, setUpsell] = useState<"free" | "plan" | null>(null);

  /**
   * Put a sentence on the screen, and settle in the same act which box it goes
   * in: the red one for a failure, the amber one for a spent quota.
   *
   * The pattern and the argument are app/notes/page.tsx:228's. Two of the
   * three writes here already remembered to clear `upsell` beside the words
   * and one — `handleFile` — did not, which was harmless only for as long as
   * the two halves shared a single red box. They no longer do: a quota is now
   * a different box with a different colour and a different role, so an
   * `upsell` outliving its sentence would announce "that photo is too large"
   * as an offer, with checkout buttons under a refusal upgrading cannot lift.
   *
   * One writer, both halves, and the second defaults to "not a quota".
   *
   * It keeps the name `setError` and the raw `useState` setter becomes
   * `setErrorText`, because the scanners in tests/ that police this screen —
   * stuck-button, withdrawn-problem, photo-measured-before-upload — find its
   * writes by looking for `setError(`. Renaming the writer would have left
   * them scanning a page with no writes in it, and passing.
   */
  function setError(message: string | null, kind: "free" | "plan" | null = null) {
    setErrorText(message);
    setUpsell(kind);
  }
  /**
   * The route's code for a failed solve, beside the sentence it was drawn as.
   *
   * Kept as a pair because `error` has other writers: a photo that is too
   * large, a file that would not load. The note below is about this failure
   * and no other, so it is drawn only while the red box still holds the very
   * sentence this code came with. A quota never gets here: both quota codes
   * return before the throw and go to the amber wall.
   */
  const [failure, setFailure] = useState<{ code: string | null; message: string } | null>(null);
  // "This is on our side", under the red box. "Couldn't reach the AI just
  // now. Try again in a moment." reads as the student's own connection. Asked
  // of /api/health/ai only once such a failure is on screen, and said only
  // when the route itself answers "down".
  const aiDown = useAiDown(isAiOutageCode(failure?.code) && error !== null && !upsell && error === failure?.message);
  const [userId, setUserId] = useState<string | null>(null);
  // Kept beside the id and read only by the upgrade prompt below: it goes into
  // the Lemon Squeezy URL so the form is prefilled at the refusal. Resolved
  // from the same session read as the id, because a second read on the click
  // is a round-trip in front of a purchase.
  const [userEmail, setUserEmail] = useState<string | null>(null);
  // Read in the same branch as the id below, for the same reason.
  const [portalUrl, setPortalUrl] = useState<string | null>(null);
  /**
   * This month's solves against the allowance, or null when there is nothing
   * honest to draw: signed out, unlimited, or a count that didn't come back.
   */
  const [usage, setUsage] = useState<Allowance | null>(null);
  // The plan that allowance was read against, or null until a read answers.
  // The wall names the plan, so a count alone is not enough to draw it.
  const [plan, setPlan] = useState<string | null>(null);
  // Which allowance read is the latest one asked for. Three places ask: the
  // mount, Analyze, and the plan changing under the screen. An older answer
  // landing after a newer one would put a spent month back over a purchase.
  const allowanceAsk = useRef(0);
  // When the answer on screen came back. State rather than a fresh timestamp
  // at each save, so opening the page and revealing the solution does not push
  // the week out again on a problem from six days ago.
  const [solvedAt, setSolvedAt] = useState<number | null>(null);
  // Whether the answer on screen last moved because the student moved it,
  // rather than because lib/solve-store.ts put back the one they left. It is
  // what separates the two below: focus follows an arrival, and a restored
  // answer is not one — it is already there when the page opens.
  const [arrivedThisVisit, setArrivedThisVisit] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);
  const cameraRef = useRef<HTMLInputElement>(null);
  // The hint replaces the upload panel outright, and the solution replaces the
  // button that revealed it, so in both cases the control the student just
  // pressed is gone and focus is on <body>. See lib/focus-on-arrival.ts.
  //
  // Both gated, because the restore below lands after this screen has mounted
  // and would otherwise read as an arrival: a student opening /solve would be
  // thrown down to last night's hint, past the page's own heading and its skip
  // link. That is the "focus moves unexpectedly" failure of WCAG 3.2.1, which
  // is the one that hook exists to avoid rather than to cause.
  const hintRef = useFocusOnArrival<HTMLElement>(hint !== null && arrivedThisVisit);
  const solutionRef = useFocusOnArrival<HTMLElement>(showSolution && arrivedThisVisit);

  // What the student has left, before they photograph a problem rather than
  // after. The quota used to arrive only as a 403, which is to say only once
  // the work was already done and the answer was a refusal.
  useEffect(() => {
    let alive = true;
    (async () => {
      const { data } = await supabase.auth.getSession();
      const uid = data.session?.user?.id;
      if (!uid || !alive) return;
      // The id is needed before the click now, not only at it: it is half the
      // key the last answer is stored under (lib/solve-store.ts), and the
      // checkout branch below reads the same value from the same place.
      setUserId(uid);
      setUserEmail(data.session?.user?.email ?? null);

      // Restored before the count, and without an await between the two calls,
      // so this lands in the same render as the id it was keyed on. The panel
      // it fills is drawn below the camera zone rather than in place of it —
      // see the thumbnail below — so the student arrives at the page they came
      // for, with last night's hint still under it instead of gone. With the
      // month spent it is the wall that stands above it (lib/solve-wall.ts).
      const last = readSolve(uid);
      if (last) {
        setSubject(last.subject);
        setProblem(last.problem);
        setHint(last.hint);
        setSolution(last.solution);
        setHintTruncated(last.hintTruncated);
        setSolutionTruncated(last.solutionTruncated);
        setShowSolution(last.showSolution);
        setSolvedAt(last.at);
      }
      // An unknown plan, an unlimited one and a count that didn't come back
      // all arrive as a null allowance, and all three draw nothing — a bar
      // with no end is noise, and a reassuring wrong number is worse than
      // none. See lib/usage-month.ts.
      const ask = ++allowanceAsk.current;
      const { allowance, plan: known, error } = await readAllowance(supabase, uid, "solve", PLAN_SOLVE_QUOTA);
      if (error) {
        console.error("[solve] couldn't read this month's usage:", error);
        return;
      }
      if (!alive || ask !== allowanceAsk.current) return;
      setUsage(allowance);
      setPlan(known);
    })().catch((e) => {
      console.error("[solve] session lookup failed:", e);
    });
    return () => {
      alive = false;
    };
  }, []);

  // What is in storage has to be what is on screen, and that is one rule, so
  // it is written in one place rather than at each of the points the answer
  // moves — the analysis that produces it and the button that reveals the
  // solution. It cannot miss one, because it is the state itself that fires it.
  //
  // Only ever writes. The three moments an answer stops being the answer each
  // clear it where they happen, because an effect that also deleted would run
  // once on mount, before the restore above, and take the answer with it.
  useEffect(() => {
    if (!userId || hint === null || solvedAt === null) return;
    saveSolve(userId, {
      subject, problem, hint, solution, hintTruncated, solutionTruncated, showSolution,
      at: solvedAt,
    });
  }, [userId, subject, problem, hint, solution, hintTruncated, solutionTruncated, showSolution, solvedAt]);

  // The purchase landing, seen from here. The amber box below opens checkout
  // in another tab, and this screen used to learn nothing from it: back on
  // /solve the box still sold Pro to a student who had just bought it.
  //
  // The count is dropped before it is read again, not after. It was read
  // against the old plan's ceiling, and "5/5" beside a plan of Pro is a spent
  // Pro month for as long as the read takes.
  usePlanRefresh(userId, plan, (next) => {
    setPlan(next);
    if (upsell && liftsSolveWall(upsell, next)) setError(null);
    setUsage(null);
    if (!userId) return;
    const ask = ++allowanceAsk.current;
    readAllowance(supabase, userId, "solve", PLAN_SOLVE_QUOTA)
      .then(({ allowance, error: usageError }) => {
        if (usageError) console.error("[solve] couldn't read this month's usage:", usageError);
        if (ask === allowanceAsk.current) setUsage(allowance);
      })
      .catch((e) => console.error("[solve] couldn't read this month's usage:", e));
  });

  // The month's count is the count the server refuses on, so a spent month is
  // known here before any photo is taken. See lib/solve-wall.ts.
  const arrival = solveWallOnArrival(usage, plan);
  const refused = error ? upsell : null;
  const wall = solveWall({
    refused,
    arrival,
    photo: image !== null,
    answer: hint !== null,
  });
  // The server's sentence when it has sent one. Otherwise the same key with
  // the same vars the route would have sent (lib/rate-limit.ts), so the wall
  // reads the same whether a request raised it or the count did.
  const said = wall && usage ? solveWallSentence(wall.kind, usage.quota) : null;
  const wallText = error && upsell
    ? error
    : said
      ? t(said.key, said.vars)
      : null;

  // The Pro wall's button goes to the billing portal, and the 403 path reads
  // that address when the refusal lands. A wall the count raises has had no
  // refusal, so it is read here, once the wall is known to be the Pro one.
  useEffect(() => {
    if (arrival !== "plan" || !userId) return;
    let alive = true;
    (async () => {
      const { row, error: portalError } = await readProfile<{ plan?: string; customer_portal_url?: string }>(
        supabase, userId, "plan, customer_portal_url");
      // A failed read and a subscriber with no portal stored both leave the
      // button on `managePlanUrl`'s fallback; only the first is a bug.
      if (portalError) console.error("[solve] couldn't read the billing portal:", portalError);
      if (alive && row?.customer_portal_url) setPortalUrl(row.customer_portal_url);
    })().catch((e) => console.error("[solve] couldn't read the billing portal:", e));
    return () => {
      alive = false;
    };
  }, [arrival, userId]);

  async function handleFile(file: File) {
    setError(null);
    try {
      const { base64, mimeType: mt } = await prepareImage(file);
      // Asked of the bytes, not of the file, and asked here rather than after
      // the upload. /api/solve caps one photo below what the platform allows,
      // which makes it a refusal a student walks into from our own picker —
      // and this screen held the exact payload the whole time. It used to draw
      // the preview, offer Analyze, and spend a minute of a phone's upstream
      // to come back with a cap and no number: "keep it under 3.5 MB", about a
      // file the student never chose, since the thing over the cap is what the
      // canvas re-encoded rather than what they picked. Cropping the file they
      // *did* choose changes none of it.
      //
      // /upload's sentence, deliberately: it is the only one that names the
      // photo, its size and the cap together, and the way out it gives — retake
      // it smaller, or crop to the part you're studying — is the one that works
      // on a payload measured in pixels. Sizes round up and caps round down so
      // the two numbers in it can never print equal. See lib/upload-limits.ts.
      const over = overImageBudget(base64);
      if (over) {
        setError(t("uploads.photoTooBig", {
          name: file.name,
          size: formatMb(locale, over.size, "up"),
          limit: formatMb(locale, over.limit, "down"),
        }));
        return;
      }
      setImage(base64);
      setMimeType(mt);
      // The photo is the question, so a new one ends the old one — and with it
      // any analysis still out for it. Same three moments as `clearSolve`, and
      // for the same reason: see lib/solve-store.ts and lib/latest-run.ts.
      abandonRun();
      setHint(null);
      clearSolve(userId);
      setSolution(null);
      setBoard({});
      setShowSolution(false);
      setSubject(null);
      setProblem(null);
    } catch {
      setError(t("solve.loadError"));
    }
  }

  /**
   * A picture let go anywhere on the page, or pasted, is the photo.
   *
   * On a laptop the problem is a screenshot on the clipboard, and this page
   * had no ear for a paste; a picture dropped beside the dashed box opened in
   * the tab instead. Both now go where the picker's own choice goes, so the
   * size check and "Couldn't load that photo" are the same ones.
   *
   * Only while the picker itself is drawn, the same two conditions as the
   * block below that draws it: a photo already held, its analysis or its
   * answer with it, is not replaced by a stray drop or paste, and over a
   * spent month there is no picker. See `takesPagePhoto`.
   */
  const closed = !takesPagePhoto({ photo: image !== null, pickerReplaced: !!wall?.replacesPicker });
  const pageFile = useRef<(file: File | undefined) => void>(() => {});
  useEffect(() => {
    pageFile.current = (file) => {
      if (file && !closed) void handleFile(file);
    };
  });
  useEffect(
    () => listenForFiles<FileList, File>(window, {
      onDrop: (files) => pageFile.current(files[0]),
      onPasteImage: (file) => pageFile.current(file),
    }),
    [],
  );

  // One at a time — see lib/single-flight.ts. `loading` disables the button a
  // render after the click, which a double-tap fits through.
  const analyze = useSingleFlight(runAnalyze);

  async function runAnalyze() {
    if (!image) return;
    // This run owns the screen from here until Clear or a new photo takes it.
    // `mine()` answers false from that moment and never true again, and every
    // write below that describes *this problem* is made only while it holds.
    const mine = startRun();
    setLoading(true);
    setError(null);
    setHint(null);
    setSolution(null);
    setBoard({});
    setHintTruncated(false);
    setSolutionTruncated(false);
    setShowSolution(false);
    setArrivedThisVisit(true);
    // What the route refused this run with, for the catch to write beside the
    // sentence. A local and not a write at the throw: the catch is where
    // `mine()` is asked, and a withdrawn run writes neither.
    let refused: { code: string | null; message: string } | null = null;

    try {
      // Inside the try, not above it with the rest of the reset: everything
      // between `setLoading(true)` and this brace runs with the button already
      // disabled and nothing to re-enable it. See tests/stuck-button.test.ts.
      clearSolve(userId);
      // Read again rather than trusting the meter drawn on mount: a solve spent
      // in another tab, on the phone this tab isn't, or before the UTC month
      // turned over happened outside what this page knows, and the number under
      // the title is the only thing the student is going on. Left stale it ends
      // up beside the refusal it contradicts — "2/5 this month" over "you've
      // used all 5 free solves" and an upgrade button between them — and the
      // claim a student believes is the one that says they still have some.
      //
      // A courtesy that saves nothing but a wrong number, not the enforcement:
      // enforceSolveQuota in lib/rate-limit.ts has the service role and the last
      // word. A count that can't be answered takes the old meter away rather
      // than leaving a guess on screen, and an unknown plan or an unlimited one
      // comes back as a null allowance and draws nothing — see
      // lib/usage-month.ts.
      if (userId) {
        // Counted as an ask so an earlier read still out cannot land over it.
        allowanceAsk.current++;
        const { allowance, error: usageError } =
          await readAllowance(supabase, userId, "solve", PLAN_SOLVE_QUOTA);
        // The refresh owns the meter even when its answer is null. Leaving the
        // earlier count in place lets a server refusal say the quota is spent
        // on the same screen whose meter says there are solves left.
        // Unguarded, like the spend below it: the meter is a claim about the
        // account and the month, not about the problem on screen, so it is
        // exactly as true after the student clears the photo as before.
        setUsage(allowance);
        if (usageError) console.error("[solve] couldn't count this month's solves:", usageError);
      }
      // The upload budget, not the model's: the body is a photo of a problem
      // carried as base64, so the slow half of this request is the student's
      // upstream on a phone, not the vision call at the other end.
      const res = await fetchWithDeadline("/api/solve", {
        method: "POST",
        signal: leaveSignal(),
        headers: { "Content-Type": "application/json", ...(await getAuthHeaders()) },
        body: JSON.stringify({ imageBase64: image, mimeType, language: locale, board: true }),
      }, { ms: UPLOAD_DEADLINE_MS, message: t("common.timedOut") });

      const r = await readApi<{ hint: string; solution: string | null; hintTruncated?: boolean; solutionTruncated?: boolean; board?: unknown; boardLocked?: boolean; boardSteps?: number }>(res);
      if (!r.ok) {
        if (r.code === "quota_solve_free" || r.code === "quota_solve_plan") {
          // Looked up here rather than on mount: the checkout link needs the id
          // to attribute the purchase, and this is the only branch that uses it.
          // getSession() reads local storage; getUser() is a network call that
          // can transiently answer null, and a null here is a checkout with no
          // buyer on it.
          const { data } = await supabase.auth.getSession();
          // A refusal is about a request the student has withdrawn: no upgrade
          // prompt, and no billing lookup behind it, for a solve nobody is
          // waiting on. The banner itself is caught by the same question in the
          // catch below, which is where every refusal here ends up.
          if (!mine()) return;
          const uid = data.session?.user?.id ?? null;
          setUserId(uid);
          setUserEmail(data.session?.user?.email ?? null);
          // Only the paid-cap prompt sends anyone to billing, and only
          // somebody already subscribed has a portal to be sent to. `plan`
          // rides along so a duplicate row can't pick the wrong URL.
          if (uid && r.code === "quota_solve_plan") {
            const { row, error } = await readProfile<{ plan?: string; customer_portal_url?: string }>(
              supabase, uid, "plan, customer_portal_url");
            if (!mine()) return;
            // Nothing better to show than `managePlanUrl`'s fallback either
            // way, so this doesn't change what the student sees — but a read
            // that failed and a subscriber with no portal URL stored used to
            // be the same silent branch, and only one of them is a bug.
            if (error) console.error("[solve] couldn't read the billing portal:", error);
            setPortalUrl(row?.customer_portal_url ?? null);
          }
          // Asked again, because the billing read above is an await and the
          // `mine()` that covers it sits inside the branch that made it — so
          // on the free path nothing has re-asked since `getSession`, and on
          // the paid one the student had a whole round trip in which to clear
          // the photo. The words and the offer are one write now, and this is
          // the last gate in front of it.
          if (!mine()) return;
          // Written here rather than thrown, which is the difference between
          // the two boxes below. The throw lands in the catch, and the catch
          // is the failure path: it logs "hint request failed" and paints the
          // sentence red. Nothing failed — the account is out of solves this
          // month, the answer is a price, and `setError` is what carries both the
          // words and which box they belong in. The `finally` still clears
          // `loading` on the way out.
          setError(apiErrorMessage(r, t, "errors.failed"), r.code === "quota_solve_free" ? "free" : "plan");
          return;
        }
        const message = apiErrorMessage(r, t, "errors.failed");
        refused = { code: r.code ?? null, message };
        throw new UserFacingError(message);
      }
      const data = r.data;

      // See lib/solve-hint.ts. This used to be a `startsWith` loop that kept the
      // matching line and discarded the rest of the field, and matched nothing
      // at all if the model bolded a label.
      // The row this request just wrote is one the mount-time count predates,
      // so the meter is a solve behind until the next load unless it's told.
      setUsage(spendOne);

      // Everything past here is the answer to the photographed problem, and the
      // photograph may be gone. Dropped rather than drawn: the alternative is a
      // hint, a subject line and a full solution appearing under an empty upload
      // zone, and saved by the effect above so they are still there tomorrow.
      if (!mine()) return;
      const parsed = parseSolveHint(data.hint);
      setSubject(parsed.subject);
      setProblem(parsed.problem);
      setHint(parsed.hint);
      setSolution(data.solution);
      // The solution's whiteboard, in memory only: lib/solve-store.ts never saves it.
      setBoard(replyBoard(data));
      setSolvedAt(Date.now());
      if (data.hintTruncated) setHintTruncated(true);
      if (data.solutionTruncated) setSolutionTruncated(true);
    } catch (err) {
      console.error("[solve] hint request failed:", err);
      // Logged either way — a failure is worth knowing about whoever is still
      // watching — but only shown to a student who is still asking.
      if (!mine()) return;
      setError(userMessage(err, t("common.error")));
      // Null for a failure that never got an answer from the route, so an
      // earlier outage's code cannot be read against this one's sentence.
      setFailure(refused);
    } finally {
      // In a finally, not after the catch: a throw from inside the catch is
      // the one path that skipped this, and the button is disabled while the
      // flag is true. The rule has no exceptions — see tests/stuck-button.test.ts.
      //
      // Unguarded for a second reason: `useSingleFlight` means there is never a
      // newer run whose spinner this could turn off. A withdrawn run still holds
      // the button until it lands, which is the honest reading — the app really
      // is busy — and it is what keeps the next Analyze from being swallowed.
      setLoading(false);
    }
  }

  function reset() {
    // The student took the question away. Whatever is still in flight was asked
    // on their behalf about a photo that is about to stop existing, so it stops
    // owning this screen here rather than when it lands. See lib/latest-run.ts.
    abandonRun();
    setImage(null);
    setHint(null);
    clearSolve(userId);
    setSolution(null);
    setBoard({});
    setShowSolution(false);
    setError(null);
    setSubject(null);
    setProblem(null);
  }

  return (
    <div className="min-h-screen font-sans" style={{ background: S.bg, color: S.text }}>
      <nav className="mx-auto flex max-w-3xl items-center justify-between px-6 py-6">
        <Link href="/" className="relative tap flex min-w-0 items-center gap-2">
          <NavLogo size={40} />
          <span className="truncate text-xl font-semibold tracking-tight">Stydra</span>
        </Link>
        <Link href="/dashboard" className="btn-ghost inline-flex items-center px-4 py-2 text-sm">
          {t("solve.myPacks")}
        </Link>
      </nav>

      <main id="main" tabIndex={-1} className="mx-auto max-w-3xl px-6 pb-24 pt-8">
        <div className="mb-8">
          <h1 className="font-display text-3xl sm:text-4xl font-bold">{t("solve.title")}</h1>
          <p className="mt-3 max-w-[var(--measure)] text-base leading-relaxed" style={{ color: S.prose }}>
            {t("solve.subtitle")}
          </p>
          {usage && (
            <div className="mt-3">
              <UsageMeter used={usage.used} quota={usage.quota} label={t("solve.solvesMeter")} />
            </div>
          )}
        </div>

        {/* Upload area. Not drawn over a spent month: the drop zone and the
            camera button would both lead to a refusal, and the wall below
            stands where they stood. That holds with last visit's answer on
            the screen too: the answer stays, under the wall. */}
        {!image && !wall?.replacesPicker && (
          <div className="space-y-4">
            {/* See app/upload/page.tsx: the input is `sr-only` rather than
                `hidden` so it keeps its place in the tab order, and the zone is
                a label so a click anywhere in it still opens the picker. On this
                screen it was the only way in — photographing a problem is the
                whole page — and it took a mouse. */}
            <input id="solve-photo" ref={fileRef} type="file" accept="image/*" className="peer sr-only"
              onChange={(e) => {
                const file = e.target.files?.[0];
                // Cleared for the reason /settings and /profile clear theirs,
                // which bites hardest here: `change` only fires when the
                // selection differs from the value already on the input, and
                // this screen's whole loop is Try another problem → pick again.
                // The same photo — a second page of the same worksheet, or a
                // retry after "Couldn't load that photo" — queued no event at
                // all, so nothing ran: no preview, no error, no change on
                // screen. The picker opened and closed and the page sat there.
                e.target.value = "";
                if (file) void handleFile(file);
              }} />
            <label
              htmlFor="solve-photo"
              className="block rounded-xl p-10 text-center cursor-pointer transition peer-focus-visible:[outline:2px_solid_var(--primary)] peer-focus-visible:[outline-offset:2px]"
              style={{ background: S.surface, border: `1px dashed ${S.border}` }}
              onDragOver={(e) => e.preventDefault()}
              onDrop={(e) => {
                e.preventDefault();
                const file = e.dataTransfer.files[0];
                if (file) void handleFile(file);
              }}
              onMouseEnter={(e) => (e.currentTarget.style.borderColor = S.primary)}
              onMouseLeave={(e) => (e.currentTarget.style.borderColor = S.border)}>
              <Icon name="camera" size={28} weight={2} className="mx-auto mb-4" style={{ color: S.primary }} />
              <p className="font-display text-lg font-semibold" style={{ color: S.text }}>{t("solve.dropPhoto")}</p>
              <p className="mt-1 text-sm leading-relaxed" style={{ color: S.prose }}>{t("solve.orBrowse")}</p>
              <p className="label mt-3">{t("solve.supports", { formats: imageFormats(locale) })}</p>
            </label>

            <input ref={cameraRef} id="solve-camera" type="file" accept="image/*" capture="environment" className="hidden"
              onChange={(e) => {
                const file = e.target.files?.[0];
                // Same as above, and a camera makes it likelier rather than
                // less: two shots of the same page can arrive with the same
                // name from the same path.
                e.target.value = "";
                if (file) void handleFile(file);
              }} />

            <button
                onClick={() => cameraRef.current?.click()}
                className="btn-ghost w-full px-5 py-3 text-sm sm:hidden">
                {t("solve.takePhoto")}
            </button>

            <div className="panel p-4">
              <p className="label mb-2">{t("solve.worksWith")}</p>
              {/* Two `min-w-0`s and a break, because these eight labels are
                  translated. A grid item and a flex item both floor themselves
                  at their own min-content, which for a subject list is the
                  longest single word in it — and German’s is
                  “Naturwissenschaftliche”, wider on its own than the 116px
                  column a 320px phone leaves here. Unfloored, it pushed the
                  whole document to 339px and every screen on this route
                  scrolled 19px sideways into nothing. */}
              <div className="grid grid-cols-2 gap-2">
                {[t("solve.w1"), t("solve.w2"), t("solve.w3"), t("solve.w4"), t("solve.w5"), t("solve.w6"), t("solve.w7"), t("solve.w8")].map((s) => (
                  <div key={s} className="flex min-w-0 items-center gap-2 text-sm" style={{ color: S.muted }}>
                    <Icon name="check" size={16} weight={2.25} style={{ color: S.primary }} />
                    <span className="min-w-0 wrap-anywhere">{s}</span>
                  </div>
                ))}
              </div>
            </div>
          </div>
        )}

        {/* Image preview */}
        {image && !hint && (
          <div className="space-y-4">
            <div className="rounded-xl overflow-hidden" style={{ border: `1px solid ${S.border}` }}>
              {/* eslint-disable-next-line @next/next/no-img-element -- base64 data URL from the user's camera; next/image cannot optimize data URLs. */}
              <img src={`data:${mimeType};base64,${image}`} alt={t("solve.problemImageAlt")} className="w-full object-contain max-h-96" />
            </div>
            <div className="flex gap-3">
              <button onClick={analyze} disabled={loading}
                className="btn-glow flex-1 px-5 py-3 text-sm disabled:opacity-60">
                {loading ? (
                  <span className="flex items-center justify-center gap-2">
                    <span className="h-4 w-4 rounded-full border-2 border-t-transparent animate-spin"
                      style={{ borderColor: S.primaryDark, borderTopColor: "transparent" }} />
                    {t("solve.analyzing")}
                  </span>
                ) : t("solve.analyzeProblem")}
              </button>
              <button onClick={reset}
                className="btn-ghost inline-flex items-center gap-2 px-5 py-3 text-sm">
                <Icon name="x" size={16} weight={2} /> {t("solve.clear")}
              </button>
            </div>
          </div>
        )}

        {/* A spent quota is amber and `status`; a failure is red and `alert`.
            Both refusals used to share the red box, so the screen that asks a
            student for $19.99 looked exactly like the screen that tells them
            the photo wouldn't upload, and a screen reader announced the offer
            as a failure. Both branches of `upsell` are quotas — free out of
            its five, Pro out of its forty — so both are amber. */}
        {/* One box for both ways the wall is raised, the count on arrival and
            the server's 403, so it is never drawn twice and the prompt inside
            it stays mounted when one turns into the other (a refusal, then
            Clear). A sibling of the preview above and of the answer below,
            inside neither, so it is drawn over an answer put back from the
            last visit with no photo; `mb-4` is the room between the two. */}
        {wall && wallText && (
          <div className={`${wall.replacesPicker ? "" : "mt-4 "}${wall.overAnswer ? "mb-4 " : ""}rounded-lg px-4 py-3`}
            style={{ background: "color-mix(in srgb, #F59E0B 12%, var(--bg))", border: "1px solid #F59E0B" }}>
            <p role="status" className="text-sm" style={{ color: "#F59E0B" }}>{wallText}</p>
            {/* Unmoved: `upgrade_shown` fires from in here, once, and it is
                the only count of how often this wall is reached. Once an
                arrival, too: the box keeps its place among its siblings when
                the answer under it goes ("Try another problem"), so the
                prompt is not mounted a second time. */}
            <UpgradePrompt kind={wall.kind} userId={userId} email={userEmail} portalUrl={portalUrl} />
          </div>
        )}
        {error && !upsell && (
          <div className="mt-4 rounded-lg px-4 py-3"
            style={{ background: "color-mix(in srgb, #F87171 10%, var(--bg))", border: "1px solid color-mix(in srgb, #F87171 35%, var(--bg))" }}>
            <p role="alert" className="text-sm" style={{ color: "#F87171" }}>{error}</p>
          </div>
        )}
        {/* Under the red box and never under the amber wall: `aiDown` is
            false whenever `upsell` is set. */}
        {aiDown && <AiDownNote className="mt-3" text={t("errors.aiDownShort")} />}

        {/* Results. Drawn on the hint alone: the wall above takes the picker
            away and leaves this, so a spent month does not cost a student the
            answer they came back to. */}
        {hint && (
          <section ref={hintRef} tabIndex={-1} aria-labelledby="solve-hint-title" className="space-y-4">
            {/* Image thumbnail. Conditional because a restored answer has no
                photo — lib/solve-store.ts says why it doesn't keep one — and
                an <img> with an empty data URL is a broken-image icon with the
                alt text beside it, which is a worse answer than no thumbnail. */}
            {image && (
              <div className="rounded-xl overflow-hidden h-32" style={{ border: `1px solid ${S.border}` }}>
                {/* eslint-disable-next-line @next/next/no-img-element -- base64 data URL; see above. */}
                <img src={`data:${mimeType};base64,${image}`} alt={t("solve.problemImageAlt")} className="w-full h-full object-cover" />
              </div>
            )}

            {/* Subject + problem */}
            {subject && (
              <div className="flex items-center gap-2 flex-wrap">
                <span className="max-w-full wrap-anywhere rounded-2xl px-3 py-1 text-xs font-medium"
                  style={{ background: TINT, border: `1px solid ${TINT_BORDER}`, color: S.primary }}>
                  {plain(subject)}
                </span>
                {problem && <p className="min-w-0 wrap-anywhere text-sm" style={{ color: S.muted }}>{plain(problem)}</p>}
              </div>
            )}

            {/* Hint */}
            <div className="panel p-6">
              <div className="flex items-center gap-2 mb-3">
                <Icon name="bulb" size={16} weight={2} style={{ color: S.primary }} />
                <h2 id="solve-hint-title" className="font-display text-lg font-semibold" style={{ color: S.text }}>{t("solve.yourHint")}</h2>
              </div>
              {/* `whitespace-pre-wrap`: a hint can be more than one line, and
                  a plain <p> would run them together into one paragraph. Not
                  `pre-line`, which keeps the breaks and folds the indent of a
                  line of code. `solveHintText` reads the hint with the lines
                  around each line, so a table is rows and not pipes; it stays
                  one paragraph for the box and the cut-off notice under it. */}
              <p className="max-w-[var(--measure)] text-base leading-relaxed whitespace-pre-wrap wrap-anywhere" style={{ color: S.prose }}>{solveHintText(hint)}</p>
              {hintTruncated && <PartialAnswer />}
              <p className="mt-4 text-sm leading-relaxed" style={{ color: S.prose }}>
                {t("solve.thinkFirst")}
              </p>
            </div>

            {/* See solution */}
            {!showSolution ? (
              <button
                onClick={() => { setShowSolution(true); setArrivedThisVisit(true); }}
                className="btn-ghost w-full px-5 py-3 text-sm"
                onMouseEnter={(e) => { e.currentTarget.style.borderColor = S.primary; e.currentTarget.style.color = S.accent; }}
                onMouseLeave={(e) => { e.currentTarget.style.borderColor = ""; e.currentTarget.style.color = ""; }}>
                {t("solve.seeSolution")}
              </button>
            ) : (
              <section ref={solutionRef} tabIndex={-1} aria-labelledby="solve-solution-title"
                className="rounded-xl p-6" style={{ background: TINT, border: `1px solid ${TINT_BORDER}` }}>
                <div className="flex items-center gap-2 mb-4">
                  <Icon name="check" size={16} weight={2.25} style={{ color: S.primary }} />
                  <h2 id="solve-solution-title" className="font-display text-lg font-semibold" style={{ color: S.text }}>{t("solve.fullSolution")}</h2>
                </div>
                {/* The whiteboard at the top of the solution, playing on its
                    own clock: /solve does not read the solution aloud. */}
                {board.boardId && (
                  <div className="mb-4">
                    <TutorBoard raw={board.board} locked={board.boardLocked} more={board.boardMore} newest speech={null} />
                  </div>
                )}
                {renderText(solution ?? "")}
                {solutionTruncated && <PartialAnswer />}
              </section>
            )}

            {/* The way from this answer to something to come back to: a pack on
                the same subject, built by /upload from the stashed topic. Above
                "Try another" because that button clears this answer. */}
            <SolveToPack userId={userId} subject={subject} problem={problem} />

            {/* Try another. Not once the month is spent, whether or not the
                wall is up yet: there is no other to try this month, and all
                the button did there was delete the answer and leave the wall
                alone. */}
            {canTryAnother({ refused, arrival }) && (
              <button onClick={reset}
                className="btn-ghost w-full px-5 py-3 text-sm">
                {t("solve.tryAnother")}
              </button>
            )}
          </section>
        )}
      </main>
    </div>
  );
}
