import { EVERYDAY_WORDS, NO_CLOSING_ENCOURAGEMENT, NO_OPENERS, plainTextRule } from "./voice-rules";

/**
 * What `/api/quiz-explain` asks the model for, in one place so the route and
 * its test read the same words.
 *
 * The prompt this replaces asked for a "study tutor" who was "brief, warm, and
 * specific" and grounded in the cards. What came back sounded like exactly
 * that: "Your cards show that minoxidil works by stimulating hair growth with
 * **consistent use**—just like retinol requires ongoing application…". A
 * citation for an opening, bold markers the screen draws as asterisks, a dash
 * holding two sentences together, and two analogies for a one-fact answer.
 * Nobody explains a missed question to a friend like that.
 *
 * So the voice is named (someone who knows the subject, talking across a
 * desk), the shape is named (why the right answer is right, then what made the
 * pick tempting and what is wrong with it), and the habits are named one by
 * one, because "be natural" is an instruction a model agrees with and then
 * writes "Great question!" under.
 *
 * Two things carried over on purpose. The cards are still all the model has —
 * the notes are not kept once a pack is made (lib/pack-source.ts) — so it may
 * say "your cards" and never "your notes". And the language note still goes
 * last, where the old prompt had it.
 *
 * The habit sentences themselves are lib/voice-rules.ts now, so the tutor, the
 * photo solver and the deep dive are told the same things in the same words.
 * What this function returns did not change by a byte when they moved.
 */
export function explainSystemPrompt(langNote: string): string {
  return `A student just got a quiz question wrong. Tell them why, the way a friend who knows the subject would say it across a desk.

Write two or three short sentences of plain text, each under about twenty words. Start with the point itself: what the correct answer is getting at and why it is right. Then say what makes their pick tempting and the one thing that makes it wrong. Then stop. Say each thing once. Both halves are owed every time, in whatever language you write: never stop after the first.

How it should read:
- ${plainTextRule(", no lists")}
- ${NO_OPENERS} Do not repeat the question back and do not praise or console.
- ${EVERYDAY_WORDS}
- At most one comparison, and only when the idea really is hard to see without it. Usually use none.
- ${NO_CLOSING_ENCOURAGEMENT}, summary or question.

The flashcards below are all you have of what they studied. You have not seen their notes, so if you must refer to the material say "your cards", never "your notes". Most of the time, just state the fact. Keep every name, date and number exactly as the question and the cards give it, and add none of your own.${
    langNote
      ? `\n\n${langNote}\nWrite it the way a native speaker would say it out loud: the polite, friendly conversational form of that language, as a kind older student would use, not the written textbook form and not a translation from English. Use that language's script only. The shape does not change with the language: first why the correct answer is right, then, by name, the answer they picked, what made it tempting and the one thing wrong with it. An explanation that never mentions their pick is half an answer.`
      : ""
  }`;
}

/**
 * The last line of the user turn: the same two halves, in the same order.
 *
 * Numbered, because in Korean the second half went missing: asked in one
 * English clause after a language note, one or two replies in three explained
 * the right answer well and never mentioned the pick. A numbered second part
 * is harder to leave off than the tail of a sentence, in any language.
 */
export const EXPLAIN_ASK =
  "In two or three short plain sentences, as running text with no numbering: (1) why the correct answer is right, and (2) why the one they chose is tempting but wrong. Part (2) is required in every language, and it names the answer they chose.";
