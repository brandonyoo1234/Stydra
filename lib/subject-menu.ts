/**
 * What the voice tutor's subject menu is entitled to say about a library.
 *
 * The menu held one array, `useState<Pack[]>([])`, and read "empty" as "this
 * student has no packs":
 *
 *   {packs.length === 0 && <p>{packsFailed ? loadFailed : noPacksYet}</p>}
 *
 * `packs` is `[]` for the whole of the read as well, and on /voice-tutor that
 * read is not behind a spinner. The screen is gated on the *plan*, so the orb,
 * the Start talking button and the subject picker are all drawn the moment the
 * plan lands — and the packs go on being fetched after that, through
 * `readOwnedAndShared`, which is one read of `packs`, one of `pack_members` and
 * one chunked read per hundred joined ids. A student who opens the picker in
 * that window is told "No packs yet — create one to study with your tutor."
 * about a library with forty packs in it, on the one screen in the app where
 * they are usually holding a phone to their ear and cannot go and check.
 *
 * What they do next is the expensive part. The menu's other row is General, the
 * tutor answers from general knowledge under it, and it answers fluently — so
 * the failure looks exactly like the product working. That is the same harm
 * `lib/pack-content.ts` refuses a turn over, arriving one screen earlier
 * through a sentence instead of an answer.
 *
 * There was a second way in, and it never came back: a throw anywhere in the
 * load — `readOwnedAndShared` rejecting, `getAuthHeaders` failing — reached the
 * effect's `.catch`, which raised `planFailed` and nothing else. `plan` is
 * already set by then, so the screen is not the PlanUnknown one; it is the
 * tutor, with `packsLoaded` false for good. "No packs yet" for the rest of the
 * visit, and a `mode=lecture` arrival stuck under "Starting lecture…" waiting
 * for a read that is over.
 *
 * So the absence of a list is its own answer, separate from a list that is
 * empty — the same three-way split `membersPanel` makes in lib/pack-members.ts,
 * with the ordinary non-empty case named too because this menu draws rows:
 *
 * - `loading` — no read has landed. Claim nothing; say we are looking.
 * - `failed`  — a read finished badly. Say so, and still draw whatever rows are
 *   in hand: a pack the student can see is worth more than a tidy error, and a
 *   partial read that ever starts keeping its rows is covered without a change
 *   here.
 * - `empty`   — a read landed, and the library really is empty. This is the one
 *   place "No packs yet" is true, and it is the invitation.
 * - `list`    — a read landed, and these are the packs.
 */

export type SubjectMenu<P> =
  | { state: "loading" }
  | { state: "failed"; packs: P[] }
  | { state: "empty" }
  | { state: "list"; packs: P[] };

/**
 * @param packs  the rows in hand — `[]` both for "none arrived" and "none
 *   exist", which is exactly why the two flags below are arguments.
 * @param loaded whether the read is over. Only something that watched the read
 *   can raise this; the array cannot say it about itself.
 * @param failed whether the read that is over ended badly. Checked first: a
 *   failure that beat the `loaded` flag is still a failure, and reporting it as
 *   "still loading" is a spinner over a read nobody is running.
 */
export function subjectMenu<P>(
  packs: readonly P[],
  loaded: boolean,
  failed: boolean,
): SubjectMenu<P> {
  if (failed) return { state: "failed", packs: [...packs] };
  if (!loaded) return { state: "loading" };
  // No `?? []`, no `?.length`: reaching here is the whole of what earns the
  // right to read this array as a fact about the student's library.
  return packs.length > 0 ? { state: "list", packs: [...packs] } : { state: "empty" };
}
