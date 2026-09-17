/**
 * What the two tutors replay to the model so a conversation is one.
 *
 * There are two of them — the text tutor in the sidebar/sheet, and the voice
 * tutor at /voice-tutor — and they post to the same route. This lived inside
 * app/loading-wrapper.tsx, next to only one of them, and the other never grew
 * a copy: every voice turn went up as a fresh conversation with no memory of
 * the last one.
 */

/**
 * A turn, as the screen holding the conversation holds it.
 *
 * Wider than the turn `/api/chat` forwards, which is `role` and `content` and
 * nothing else — see `recentHistory`, which is what narrows one to the other.
 */
export type TutorMessage = {
  role: "user" | "assistant";
  content: string;
  /**
   * This bubble is ours, not the model's: a dropped connection, a timeout, a
   * rate limit, an empty answer. It is on screen because a tutor that goes
   * quiet is worse than one that says why — and it is marked because the next
   * turn must not replay it as something the tutor said. See `recentHistory`.
   */
  failed?: true;
};

/**
 * Turns to replay as context. Twelve is six exchanges — enough to hold a
 * thread, and bounded so a long session doesn't grow the prompt without end.
 * The route accepts `MAX_HISTORY_TURNS` (20); staying under it means the cap
 * is ours to tune without a server change.
 *
 * Even, and `recentHistory` counts on it: what it replays are exchanges, and an
 * odd window would cut the last one in half at the front.
 */
export const TUTOR_HISTORY_TURNS = 12;

/**
 * The tail of the conversation, in the shape the model expects.
 *
 * The client never sent this. Every message went up as a fresh conversation
 * with no memory of the last one — while the tutor's whole system prompt is the
 * Feynman loop, which ends each answer by asking the student to explain the idea
 * back. They would explain it back, and the model would receive that answer with
 * no idea what question it had asked. The single most valuable thing the tutor
 * does was the thing least able to work.
 *
 * Complete exchanges only, and that is the rule the rest of this follows from.
 * A transcript is not a conversation: both screens put their own failures in it,
 * because a tutor that goes silent is indistinguishable from one still thinking.
 * Those bubbles were replayed as the model's own words, so the turn after a
 * dropped connection told the model it had said "something went wrong, try
 * again" — and the Feynman loop, whose every answer ends in a question, was
 * handed a turn that ends in nothing to answer. The rate-limit sentence is
 * worse: the model reads its own refusal and plays along with it.
 *
 * A question is worth replaying because of the answer that followed it, so a
 * question nothing came back for goes too. That is not tidiness — /voice-tutor
 * appends the student's turn before the request and appends no reply when the
 * request throws, so one blip left an unanswered question in the array for the
 * rest of the session, and every later turn arrived as two `user` messages in a
 * row.
 *
 * It also decides where the window starts, which used to be its own rule: the
 * API requires the first message to be the user's, and a tail of a fixed length
 * lands mid-exchange half the time. Exchanges are pairs, so a tail of them
 * cannot.
 *
 * `role` and `content` and nothing else: `failed` is this module's, the voice
 * tutor's turns carry a `hidden` flag so its kickoff prompt stays out of the
 * transcript, and the Anthropic API rejects a message object with a field it
 * doesn't know. Picking the two fields here rather than trusting the caller's
 * object is what keeps all of that a rendering concern instead of a 400 from
 * the model.
 */
export function recentHistory(messages: readonly TutorMessage[]): TutorMessage[] {
  const exchanges: TutorMessage[] = [];
  for (let i = 0; i < messages.length; i++) {
    const question = messages[i];
    const answer = messages[i + 1];
    if (question.role !== "user") continue;
    if (answer?.role !== "assistant" || answer.failed) continue;
    exchanges.push(question, answer);
    i++;
  }
  // An even window over an even list, so the tail is still whole exchanges and
  // still starts on the student.
  return exchanges
    .slice(-TUTOR_HISTORY_TURNS)
    .map(({ role, content }) => ({ role, content }));
}

/**
 * The same narrowing, for a caller this module cannot see.
 *
 * `recentHistory` is what the two screens send. It is not what the route
 * receives: /api/chat is reachable with any session and a handwritten body,
 * and what `history` held reached the model verbatim — `checkCards` counts the
 * entries and the characters in them and never looks inside one. So a single
 * `{}` in that array was a 400 from Anthropic, and a provider failure refunds
 * the turn by deleting the api_usage row: plan quota, per-minute burst and
 * monthly cap handed back together. A caller could manufacture the outage the
 * refund exists for, and loop it.
 *
 * The same two fields as above, and the rule that was only implicit in
 * "exchanges": the conversation starts on the student, because the API refuses
 * one that starts on the assistant.
 */
export function replayableHistory(history: unknown): TutorMessage[] {
  const turns: TutorMessage[] = [];
  for (const entry of Array.isArray(history) ? history : []) {
    if (typeof entry !== "object" || entry === null) continue;
    const { role, content } = entry as { role?: unknown; content?: unknown };
    if (role !== "user" && role !== "assistant") continue;
    // A turn with nothing in it is the other 400: the API takes no empty
    // message, and a string of spaces is one.
    if (typeof content !== "string" || content.trim() === "") continue;
    turns.push({ role, content });
  }
  while (turns.length > 0 && turns[0].role !== "user") turns.shift();
  return turns;
}
