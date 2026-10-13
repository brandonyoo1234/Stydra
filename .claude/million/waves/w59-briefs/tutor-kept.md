# tutor-kept — the typed tutor's conversation survives a reload or a phone evicting the tab

## Problem (main 8725da3e)
app/ai-tutor-chrome.tsx:310 `const [messages, setMessages] = useState<SidebarMessage[]>([])` is the conversation's only home. The file reads and writes no
storage for it (grep sessionStorage/localStorage: nothing), and lib/tutor-store.ts does not exist. The history sent to the model is derived from that state
(:584 `recentHistory(messages)`; lib/tutor-history.ts TUTOR_HISTORY_TURNS = 12), so a reload also wipes the model's memory of the question it just asked.
Each reply is metered against the free month (`readAllowance(…, "chat", PLAN_CHAT_QUOTA)`, :622). Read from code; not reproduced in a browser.
Who / cost: every student using the tutor on a phone. Switching to another app long enough for the browser to drop the tab, or a refresh, returns an empty
tutor: the free replies they spent are gone from the screen and the next question goes up with no history, so the "explain it back" loop answers nonsense.
The tutor is what Pro is sold on and the free allowance is its trial. Dropped by the w58 planner (Session 68 (d) 3), not shipped.

## Fix
New lib/tutor-store.ts modelled on lib/quiz-run-store.ts (scopedKey from lib/user-scope.ts, a max age, a size cap, coercion on read):
- One conversation per account (the hook's thread is already one across packs), in sessionStorage: survives reload and tab restore, dies with the tab.
- `readTutor(userId, now?)`, `saveTutor(userId, messages, now?)`, `forgetTutor(userId?)`. Bounded to the last 2 x TUTOR_HISTORY_TURNS messages AND a character
  cap (drop the oldest whole exchanges first, never half of one); max age 12 h; anything malformed, expired or for another account reads as "nothing kept".
- Keep `failed`, `retryable` and `truncated` as they are on each message (see SidebarMessage :202-213 and TutorMessage in lib/tutor-history.ts), so a restored
  failed turn is still drawn failed and still dropped by `recentHistory`. A restored failed turn's Try again must work or not be offered: read how `retryText` is held (:705) and decide; say which in a comment.
- Storage that throws or is absent (private window) is "nothing kept", silently.
In `useAITutor`:
- When `userId` becomes known, seed `messages` from the store ONLY if `messages` is still empty (a question already asked in this mount wins).
- Write on each settled turn: after the reply (or the failure) is appended, never while `loading`, so a half stream is never restored as an answer.
- If the signed-in account is not the one a stored thread belongs to, it is not read (scopedKey gives this; test it). Read
  tests/tutor-turn-belongs-to-the-session-that-asked.test.ts first: the same rule applies to what is stored.
- The restored thread opens where a returning reader expects: read tests/tutor-reply-top-and-retry.test.ts and do not let a restore scroll or steal focus,
  and do not let speech (`speak`) read a restored reply aloud (tests/tutor-speech-close.test.ts).
Sign-out: lib/sign-out.ts `signOutOfThisDevice` (:132) calls `forgetTutor` before it leaves, on both the success and the failure path.

## Owned files
lib/tutor-store.ts (new) · app/ai-tutor-chrome.tsx · lib/sign-out.ts · tests/tutor-store.test.ts (new) · tests/sign-out.test.ts (add a case; do not rewrite)

## Reproduce before / measure after (local build, fake Supabase, /api/chat answered by your harness; no model call)
- Ask two questions, reload. Before: 0 messages drawn and the third request's `history` is []. After: both exchanges drawn, and the third POST's `history`
  carries them (print the request body). Phone sheet at 390x844 and the desktop rail at 1280.
- A failed turn (502), reload: drawn as failed, not sent as history.
- Sign out, sign in as a second fake account: tutor empty; sessionStorage holds no thread of the first account.
- Reload mid-stream (reply half arrived): the half reply is not restored as an answer; the question is either absent or shown with no reply (say which).
- The meter (`usage`) after a reload still shows the server's count (it is read from the server, not stored): confirm no double counting and no extra /api/chat call on restore.

## Tests that must fail on main
tests/tutor-store.test.ts with a fake Storage: round trip; bound by count and by characters (whole exchanges dropped oldest first); expiry at 12 h; another
account's thread not read; `forgetTutor` clears; malformed JSON and a wrong-shaped message read as empty; a throwing Storage reads as empty and save does not throw.
Source pins: the hook seeds only when messages is empty and saves outside `loading`; sign-out calls forgetTutor on both paths.
Mutants (shasum backup, byte-for-byte restore): remove the account check; remove the character bound; save while loading — each must fail.

## Do not change
The voice tutor (app/voice-tutor), the chat route, lib/tutor-history.ts's rules, the allowance read, `replyLines` and the bubble rendering (lib/reply-lines.ts is
another item's), the tutor's entry events (lib/tutor-entry.ts), any dictionary. Lean wave: tsc + your test files + the existing tutor-*.test.ts files + eslint on touched files.
Hard rules: fake Supabase only, kill switch on, no live model call, never push.
