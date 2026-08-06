/**
 * Deciding whether the tutor should stop talking because the student started.
 *
 * The voice tutor listens and speaks through the same device. Both status lines
 * it shows during a reply — "Tap orb or speak to interrupt" and, in lecture
 * mode, "Speak anytime to ask a question" — promise that talking over it works.
 * It didn't: the recogniser was only started again from `speak`'s `onEnd`, so
 * for the whole time the tutor was speaking there was no microphone open and
 * nothing to interrupt with. The one line in the screen that handled the case
 * was unreachable, the way an error handler for an error nobody raises is.
 *
 * Opening the microphone during the reply is most of the fix and all of the new
 * risk, because now three different things arrive on the same channel:
 *
 *   1. the student, who should stop the tutor mid-word;
 *   2. room noise the recogniser turned into a stray syllable, which should be
 *      ignored — cutting a lecture off because a chair moved is worse than not
 *      supporting interruption at all, since it happens when nobody asked for
 *      anything and there is no way to ask for the rest of the sentence back;
 *   3. the tutor's own voice, coming back in through the speaker.
 *
 * (3) is the one that decides whether this can ship. A student on a phone
 * without headphones has the tutor's audio going straight into the microphone,
 * so a rule that stops on any speech stops on the first syllable the tutor
 * itself says, every time. That failure is total and it is the *default*
 * hardware setup, so echo is rejected first and generously below.
 *
 * This file is the judgement and nothing else — no browser API, no React — so
 * the part that decides whether a lecture keeps playing is testable without a
 * microphone. Everything around it is wiring.
 */

/**
 * Why the tutor did or didn't stop.
 *
 * Three outcomes rather than a boolean because the two rejections are not the
 * same event and the caller treats them differently: `noise` is discarded, and
 * `echo` means the recogniser is hearing the speaker and the transcript it has
 * built is not the student's — the screen must not put it in the box where the
 * student's words go.
 */
export type BargeIn = "speech" | "noise" | "echo";

/**
 * Two letters, not one.
 *
 * The classic false positive is a single stray character: recognisers emit
 * one-letter interim tokens for a cough, a door, a knock on the desk. Real
 * interruptions are words — "wait", "stop", "no", "next", "why" — and the
 * shortest of those still clears two.
 *
 * The honest limit: in Chinese and Japanese one character can be a whole word,
 * so 次 ("next") spoken alone reads as noise here and the student has to tap
 * the orb. Taking it to one character instead would trade that for every stray
 * syllable in ten languages stopping the tutor, which is the failure that has
 * no recovery — so the floor stays, and this is the cost.
 */
const MIN_LETTERS = 2;

/**
 * Only used when the browser actually reports one.
 *
 * Interim results carry `confidence: 0` in Chrome — not "no confidence" but
 * "not scored yet" — and interim results are the whole point here, since
 * waiting for a final one means waiting for the student to stop talking before
 * the tutor does. So zero has to pass, and this can only reject a result the
 * browser scored and scored badly.
 */
const MIN_CONFIDENCE = 0.3;

/**
 * Sounds that are not an interruption in any language that uses them.
 *
 * Deliberately short and deliberately Latin-script. A filler list is
 * language-specific and this app runs in ten languages, so this cannot be
 * complete and is not trying to be — it catches the handful that recognisers
 * emit constantly while somebody is *listening* rather than talking, and every
 * language it doesn't cover simply falls through to the length rule above,
 * which is where it was before this list existed.
 *
 * Exported so the test can hold every entry to the rule rather than the three
 * someone thought to type out; a filler added here and silently misspelled is
 * a word that stops the tutor.
 */
export const FILLERS = new Set([
  "uh", "um", "erm", "hm", "hmm", "mm", "mmm", "ah", "aah", "eh", "er", "oh",
  "uhh", "umm", "huh", "mhm", "uh-huh", "hmmm",
]);

/** Letters only, lowercased, spacing collapsed — the form both sides compare in. */
function normalize(text: string): string {
  return text
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\s]/gu, " ")
    .replace(/\s+/g, " ")
    .trim();
}

export type BargeInInput = {
  /** The transcript so far, interim or final. */
  heard: string;
  /**
   * What the tutor is saying right now, if it is saying anything.
   *
   * The whole reply, not the current sentence: `speak()` splits text into
   * utterances and the browser queues them, so by the time a fragment comes
   * back through the microphone the screen has no way to say which piece was in
   * the air. Comparing against all of it is what makes the check work at all,
   * and it is also why it is generous — see `echo` below.
   */
  spoken?: string;
  /** `confidence` from the recognition result, if the browser scored it. */
  confidence?: number;
};

/**
 * Should the tutor stop talking?
 *
 * The order matters. Echo is tested before length, because a fragment of the
 * tutor's own reply is a perfectly well-formed phrase and passes every test
 * for "this is a real word" — being real words is what it is.
 *
 * **Where this is deliberately wrong.** A student who interrupts using a word
 * the tutor is in the middle of saying — "photosynthesis?" during a reply about
 * photosynthesis — reads as echo, and the tutor talks on. That is the most
 * likely word for a student to pick, so this is not a rare case. It is still
 * the right trade: the cost is one interruption that needs the orb tapped
 * instead, against a tutor that cuts itself off on its own voice within the
 * first second and can never finish a sentence on a phone speaker. One of those
 * has a way out on screen and the other doesn't.
 */
export function classifyBargeIn({ heard, spoken, confidence }: BargeInInput): BargeIn {
  const text = normalize(heard);
  if (!text) return "noise";

  // Scored, and scored badly. Unscored (0) is not a low score — see MIN_CONFIDENCE.
  if (typeof confidence === "number" && confidence > 0 && confidence < MIN_CONFIDENCE) {
    return "noise";
  }

  const reply = spoken ? normalize(spoken) : "";
  // Substring, not equality: what comes back through the speaker is a fragment
  // of the reply starting and ending wherever the recogniser happened to cut,
  // so an exact match would almost never fire and the check would read as
  // present while doing nothing.
  if (reply && reply.includes(text)) return "echo";

  const words = text.split(" ").filter(Boolean);
  if (words.every((w) => FILLERS.has(w))) return "noise";

  // Counted across the whole transcript rather than per word: "a b" is two
  // one-letter tokens and no more a word than "a" alone, and scripts that don't
  // use spaces arrive as a single token either way.
  const letters = text.replace(/[^\p{L}]/gu, "").length;
  if (letters < MIN_LETTERS) return "noise";

  return "speech";
}
