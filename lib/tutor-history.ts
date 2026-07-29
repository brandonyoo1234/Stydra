/**
 * What the two tutors replay to the model so a conversation is one.
 *
 * There are two of them — the text tutor in the sidebar/sheet, and the voice
 * tutor at /voice-tutor — and they post to the same route. This lived inside
 * app/loading-wrapper.tsx, next to only one of them, and the other never grew
 * a copy: every voice turn went up as a fresh conversation with no memory of
 * the last one.
 */

/** A turn, in the shape /api/chat forwards to the model. */
export type TutorMessage = { role: "user" | "assistant"; content: string };

/**
 * Turns to replay as context. Twelve is six exchanges — enough to hold a
 * thread, and bounded so a long session doesn't grow the prompt without end.
 * The route accepts `MAX_HISTORY_TURNS` (20); staying under it means the cap
 * is ours to tune without a server change.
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
 * Trimmed from a leading assistant turn because the API requires the first
 * message to be the user's, and a window taken from the end lands mid-exchange
 * half the time.
 *
 * `role` and `content` and nothing else: the voice tutor's own turns carry a
 * `hidden` flag so its kickoff prompt stays out of the transcript, and the
 * Anthropic API rejects a message object with a field it doesn't know. Picking
 * the two fields here rather than trusting the caller's object is what keeps
 * that a rendering concern instead of a 400 from the model.
 */
export function recentHistory(messages: readonly TutorMessage[]): TutorMessage[] {
  const tail = messages.slice(-TUTOR_HISTORY_TURNS);
  const trimmed = tail[0]?.role === "assistant" ? tail.slice(1) : tail;
  return trimmed.map(({ role, content }) => ({ role, content }));
}
