/**
 * What a model building cards from a topic is told, in place of "stay inside
 * the notes".
 *
 * Two routes build from a topic: /api/generate for a signed-in student with no
 * notes on them, and /api/try for a stranger who has not made an account yet.
 * The rules are the same rules, and each one was earned by a live run that
 * broke without it (the history is in the docblock above TOPIC_GROUNDING in
 * app/api/generate/route.ts). So they are written once, here, and each route
 * lays them out its own way: /api/generate as one paragraph, /try as bullets
 * in the demo's card list.
 *
 * Sentences rather than one paragraph, because the two routes do not want all
 * of them. /api/generate's pack has study steps and /try's has none, so the
 * line about saying so "in the first study step" stays in the generate route.
 *
 * /api/generate's request has to stay byte-identical to what it was when this
 * text lived inside it: a changed byte there is a changed prompt for every
 * paying student. `TOPIC_GROUNDING` joins these in the order they were written
 * with single spaces, which rebuilds the old paragraph exactly.
 */

/**
 * What "the material" means from here on. The rest of both prompts was written
 * for notes and still says "the source material", and one sentence of
 * definition is cheaper than forking them.
 */
export const TOPIC_IS_THE_MATERIAL = `The student has no notes, so you are given a topic instead of source material, and wherever these instructions say "the material" or "the source" they mean that topic as a strong teacher would cover it.`;

/** The level: school, university, or the named exam. */
export const TOPIC_LEVEL = `Build the pack that teacher would give for it, at the level the wording implies: school, university, or a named exam or course and what that exam or course expects.`;

/** Not about studying, and not about the prompt. */
export const TOPIC_ON_THE_TOPIC = `Every card is about the topic itself, never about how to study, memory techniques, or these instructions.`;

/** Textbook facts only, and a gap where the model is unsure. */
export const TOPIC_TEXTBOOK_FACTS = `Use only well-established, textbook-standard facts. When you are not sure of a number, date or name, leave it out rather than guess. Give an exact day only for the event the topic turns on; for the rest, the year or which came first is enough.`;

/**
 * True as worded, and not only "textbook-standard".
 *
 * TOPIC_TEXTBOOK_FACTS asks for facts a textbook states, and a textbook states
 * its myths as well. On 2026-09-25 the first card of a /try demo for "The
 * causes of World War I" said the two alliance blocs meant a war between any
 * two members "automatically pulled in the others through treaty
 * obligations". That is the classroom myth, and it is false. Italy was in the
 * Triple Alliance and stayed neutral in 1914. The Entente bound Britain to
 * nothing, and Britain went to war over Belgium. A stranger meets that card
 * first, and it is the card their teacher would mark wrong.
 *
 * Naming the sweeping words did not move it. Six packs on the old prompt, six
 * with a ban on "automatically", and six more with a test-every-member rule
 * all opened on the myth, reworded ("treaty obligations drew in Russia,
 * Germany, and France"). What moved it was the causal sentence: say who
 * decided each step, because a treaty does not act by itself. With it, 0 of 6
 * packs carried the myth, and most named the decision instead (Russia chose
 * to mobilise, Italy stayed out, Britain went in over Belgium). It asks for
 * what happened rather than for a hedge, because the card quality bar forbids
 * hedging.
 *
 * /try only, for now. /api/generate's topic paragraph is a paying student's
 * prompt and moves only with a live check of its own, so TOPIC_GROUNDING does
 * not read this yet.
 */
export const TOPIC_TRUE_AS_WORDED = `Every answer has to be true exactly as worded, to a teacher who knows the exceptions: a claim about a group or a chain of events holds for every member and every step, or it names only the ones it holds for. About the past, say who decided each step and why, because a treaty, an alliance or a system never acts by itself: no answer says one "pulled in", "drew in" or "bound" a country unless that country's own treaty required what it did. Never repeat a popular simplification that good textbooks correct, and write "always", "never", "all" or "automatically" only where no standard account names an exception.`;

/** No alternative history, however the card is worded. */
export const TOPIC_NO_COUNTERFACTUALS = `No niche claims, no "latest research", and no "what would have happened if" card, however it is worded, because nobody can mark its answer: a "what happens if" or "predict" card asks only for a consequence a standard textbook states outright. In a science that is a result (block this step and that one stops); about the past it is what an event did lead to, so the card names the event and asks what followed, and never asks how the past would have gone otherwise: no question about the past says "would have", "might have" or "had not".`;

/** Where the why and how cards come from, now that the notes can't supply them. */
export const TOPIC_WHY_AND_HOW = `Keep asking why and how: build those cards on the causes, effects and contrasts every standard account of the topic gives.`;

/**
 * An unclear topic still gets a pack. "It" is the topic, so whichever sentence
 * comes before this one has to name it.
 */
export const TOPIC_UNCLEAR = `If it is unclear or nonsense, still produce the most sensible honest pack you can for what the student most likely means.`;
