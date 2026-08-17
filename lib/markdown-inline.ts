/**
 * Emphasis markers taken off a model's prose, without taking the maths with
 * them.
 *
 * Three screens draw a model's answer by hand rather than pull a markdown
 * parser into the browser bundle for a few line shapes: the photo solver's
 * worked solution (app/solve/page.tsx), the tutor's replies
 * (app/loading-wrapper.tsx), and pack study plans (app/pack/[id]/page.tsx). The
 * first two stripped every `[*][*]`, then every `[*]`; the third stripped runs
 * of them without asking what they meant. That is not "remove the emphasis
 * markers". It is "remove asterisks", and on these screens an asterisk is often
 * an operator.
 *
 * So a solution that the model wrote as
 *
 *     Step 2: multiply both sides by 3: 3 * (x + 2) = 15
 *     Area = 1/2 * b * h
 *     The mass is 5 * 10^3 kg
 *
 * reached the student as `3  (x + 2) = 15`, `Area = 1/2  b  h` and
 * `5  10^3 kg`. Every operator gone, nothing on screen saying anything had
 * been changed, and an equation in front of the student that is not the one
 * the model wrote — which is worse than an error, because it reads like an
 * answer and gets copied into homework. `2 ** 3` lost both of its stars to the
 * first pass and became `2  3`, an equally plausible and equally wrong sum.
 *
 * The rule here is the one the old code did not have: **an asterisk is a
 * delimiter only when it delimits something.** An opening marker is
 * immediately followed by a non-space character and a closing marker is
 * immediately preceded by one. This renderer is deliberately more
 * conservative than CommonMark as well: a marker beside a letter or number on
 * its outside is content. That is what stops the two operators in
 * `4*3 and 2*x` being mistaken for one long emphasis run. An asterisk that is
 * not half of a matched pair is the student's text and survives, including an
 * unclosed one: a reply cut off at its token ceiling (see
 * components/PartialAnswer.tsx) regularly ends part-way through a marker, and
 * showing a stray star is honest where deleting a multiplication sign is not.
 *
 * Underscores are deliberately left alone. `x_1`, `v_max` and `E_k` are
 * ordinary in this app's material and `_emphasis_` is rare in a model's prose,
 * so trading the first for the second is the wrong way round. This file is
 * about asterisks because that is what was being deleted.
 */

/**
 * `**strong**`, and it runs first so that the two-star form is claimed before
 * the one-star form can read the pair as an empty emphasis.
 *
 * The content may itself contain a lone asterisk — `\*(?!\*)` — because
 * `**multiply 3 * 4**` is a bolded line of arithmetic and the operator inside
 * it belongs to the student. It is lazy so that two runs on one line stay two
 * runs rather than one that swallows the words between them.
 */
const STRONG = /(?<![\p{L}\p{N}])\*\*(?=\S)((?:[^*]|\*(?!\*))*?\S)\*\*(?![\p{L}\p{N}])/gu;

/**
 * `*emphasis*`.
 *
 * The opener may not touch a space or another asterisk on its inside, and the
 * content may not end with either. Those conditions are what a space-flanked
 * asterisk fails on both counts: it can never open a run (a space follows it)
 * and never close one (a space precedes it), so `3 * 4` comes out of here
 * exactly as it went in. The outside-boundary assertions protect the equally
 * ordinary unspaced form: neither star in `4*3 and 2*x` can open or close an
 * emphasis run through the prose between the two calculations. They also keep
 * this one-star pass from taking one star from each `**` in two exponentiations.
 * Unicode letter and number classes make that protection hold in every
 * supported language.
 */
const EM = /(?<![\p{L}\p{N}*])\*(?=[^\s*])([^*]*?[^\s*])\*(?![\p{L}\p{N}*])/gu;

/**
 * The line as the student should read it: emphasis unwrapped, everything else
 * — every character, in the order it arrived — left where it was.
 */
export function stripEmphasis(text: string): string {
  return text.replace(STRONG, "$1").replace(EM, "$1");
}
