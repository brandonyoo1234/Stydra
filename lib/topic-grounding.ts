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
 * A changed byte in /api/generate's request is a changed prompt for every
 * paying student, so a sentence reaches it only with a live check of its own.
 * `TOPIC_GROUNDING` joins these in the order they were written with single
 * spaces. When this text moved here that rebuilt the old paragraph exactly.
 * The two sentences it has gained since sit straight after the textbook line:
 * TOPIC_TRUE_AS_WORDED, as it does in /try's bullets, and then
 * TOPIC_TRUE_IN_STEPS, which only the generate route reads. That one is about
 * study steps too, but it lives here beside the rule it extends.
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
 * /api/generate took it the same day, after a live check of its own: a free
 * first pack for that topic, sent to the model exactly as the route builds it.
 * On the old paragraph, 3 of 3 packs had the myth on a card ("mobilisation by
 * one power automatically triggered declarations of war by others"), and one
 * made Russia's mobilisation for Serbia a treaty obligation that never
 * existed. With this sentence 0 of 3 did, and each had a card saying the
 * alliances were not automatic. It did not leave the pack, though. It moved
 * into the study guide, which /try does not have (see TOPIC_TRUE_IN_STEPS).
 */
export const TOPIC_TRUE_AS_WORDED = `Every answer has to be true exactly as worded, to a teacher who knows the exceptions: a claim about a group or a chain of events holds for every member and every step, or it names only the ones it holds for. About the past, say who decided each step and why, because a treaty, an alliance or a system never acts by itself: no answer says one "pulled in", "drew in" or "bound" a country unless that country's own treaty required what it did. Never repeat a popular simplification that good textbooks correct, and write "always", "never", "all" or "automatically" only where no standard account names an exception.`;

/**
 * TOPIC_TRUE_AS_WORDED's reach, on the route whose pack is more than cards.
 *
 * That rule talks about answers, because /try's pack is nothing but cards. An
 * /api/generate pack also has a study guide and key concepts, and on the rule
 * alone the myth left the cards and moved into them. All three live WWI packs
 * had a card saying the alliances were not automatic, and all three still told
 * the story in a study step or a key concept with the system as the actor
 * ("the alliance system and pre-existing military timetables then drew in the
 * other great powers").
 *
 * What it did, and what it did not. Its first wording (2026-09-25) had no
 * "about the past", and three WWI packs on it had no alliance pulling a
 * country in anywhere: their steps named each decision (the Tsar chose to
 * mobilise, the British cabinet chose to act over Belgium). The story's other
 * half stayed. In all three a plan or a timetable still did the acting in a
 * step or on a card ("military timetables took over and Belgium had to be
 * invaded"), and one card had Germany declare war on Russia "after Russia
 * completed mobilisation", which it had not. The old paragraph's packs tell
 * the timetable story the same way, so that half is not this sentence's doing,
 * and it is not fixed by it either.
 *
 * "About the past" came next, because "who decided" is a question a science
 * has no answer to, and the unscoped line forbade "a system" to act in every
 * subject. Le Chatelier's principle is that a system at equilibrium, once
 * disturbed, shifts to oppose the change, and a chemistry pack has to say it
 * in those words. It is the scope TOPIC_TRUE_AS_WORDED's causal sentence
 * already had. Four packs on it outside history (AP Chemistry equilibrium,
 * photosynthesis, zh 化学, ko 광합성) never asked who decided anything, and
 * the chemistry pack stated Le Chatelier with the system as the actor,
 * correctly. Three WWI packs on it came back close to the first wording but
 * not the same. One study step, straight after "these alliances were not
 * automatic triggers", still let the blocs "draw in Russia …, then Germany …,
 * then France and Britain", and each pack had a key concept where the
 * Schlieffen Plan's execution "brought Britain into the war" or its timetable
 * "pressured German leaders". Each also had a card correcting the myth.
 *
 * So the alliance myth was in 3 of 3 packs on the old paragraph, 0 of 3 on the
 * first wording and 1 of 3, hedged, on this one. Three a side proves none of
 * it: 3 against 0 is p = 0.1 and 3 against 1 is p = 0.4 (Fisher, two-sided),
 * and the timetable half turns up under every wording. What this line has is a
 * direction, not a result.
 *
 * It also costs length. The WWI packs on it wrote 3,726 to 3,876 output tokens
 * and showed a first card at 40 to 43 s. The old paragraph gave 3,241 to 3,610
 * tokens and 35 to 41 s, and the first wording 4,031 to 4,435 and 44 to 46 s.
 *
 * Only /api/generate reads this. /try has no study guide to hold to it, and its
 * request stays byte for byte what its own live check ran on. It sits here,
 * beside the rule it extends, rather than in the route with the other
 * study-step line, so the two are read and changed together.
 */
export const TOPIC_TRUE_IN_STEPS = `The study guide and the key concepts are held to that as strictly as the cards. About the past, where a study step tells how one event led to the next, it names who decided, and never makes an alliance, a system or a timetable the one that acted.`;

/** No alternative history, however the card is worded. */
export const TOPIC_NO_COUNTERFACTUALS = `No niche claims, no "latest research", and no "what would have happened if" card, however it is worded, because nobody can mark its answer: a "what happens if" or "predict" card asks only for a consequence a standard textbook states outright. In a science that is a result (block this step and that one stops); about the past it is what an event did lead to, so the card names the event and asks what followed, and never asks how the past would have gone otherwise: no question about the past says "would have", "might have" or "had not".`;

/** Where the why and how cards come from, now that the notes can't supply them. */
export const TOPIC_WHY_AND_HOW = `Keep asking why and how: build those cards on the causes, effects and contrasts every standard account of the topic gives.`;

/**
 * An unclear topic still gets a pack. "It" is the topic, so whichever sentence
 * comes before this one has to name it.
 */
export const TOPIC_UNCLEAR = `If it is unclear or nonsense, still produce the most sensible honest pack you can for what the student most likely means.`;
