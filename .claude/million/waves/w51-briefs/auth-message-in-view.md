# auth-message-in-view — /auth's error and "reset link sent" are drawn where the student is looking

## Problem (verified on main)
app/auth/page.tsx:1086 (`<p id="auth-error" role="alert" className="mt-6 …">`) and :1097
(`<p role="status" className="mt-6 …">`) render after `</form>` (:1050), below the submit
button (:1003), the second button, the Terms line and the have-an-account line. No
scrollIntoView anywhere in the file. Auditor (harness /private/tmp/claude-501/-Users-brandon-memora/4f05facd-6b6f-4f70-af01-c74187e83985/scratchpad/w51-acct/walk3.mjs, shots in
/private/tmp/claude-501/-Users-brandon-memora/4f05facd-6b6f-4f70-af01-c74187e83985/scratchpad/w51-acct/shots/): after a wrong password, Forgot password?, or signup with a taken email the
box top is at 559-653 px with scrollY 0 and focus still in #password. Outside the viewport in
9/9 cases at 320x568 (en/ko/si), at 360x640 for login-wrong and forgot, at 375x667 for en
login-wrong (597-683); behind the keyboard on every phone. /reset-password already puts its
alert above Save (444-510 px).

## Who / cost
Every phone student who mistypes a password, asks for a reset, or signs up with a registered
email: the button spins, nothing visibly changes. Forgot is worst: the mail was sent and they
are never told. A returning or would-be-paying student who cannot get in is a lost account.

## Fix (app/auth/page.tsx)
Move both blocks inside the form, directly above the submit button (below the Forgot password?
link), keeping id="auth-error", roles and wording so aria-describedby from groupFieldError
(:893, :921) still resolves; adjust the margin. Add an effect keyed on error/message that calls
ref.current?.scrollIntoView({ block: "nearest" }). Mind the Forgot link's 44 px tap region
(after:-bottom-[20px], tests/auth-login-tap.test.ts): the message must not sit under that
pseudo-element so a press on it still works, and first-paint layout with no message must be
byte-for-byte the same height as today (no reserved gap). No copy or dictionary change.

## Owned files
app/auth/page.tsx, tests/auth-message-in-view.test.ts

## Reproduce before / measure after
Production build, faked Supabase, headless Chrome at 320x568 and 375x667, en/ko/si. Before:
#auth-error rect bottom > innerHeight, scrollY 0. After: for login-wrong, signup-taken and
forgot-sent ([role=status]) the rect is fully inside the viewport and its bottom <= the submit
button's top; Forgot still pressable 15 px under its words; Google-in-webview hint (if drawn
with the error) still shown; no layout shift on a page with no message.

## Tests that must fail on main
tests/auth-message-in-view.test.ts: in the source, index of id="auth-error" and of the status
block < index of type="submit" and < index of `</form>`; scrollIntoView present. Mutation:
move one back -> red. Keep green: auth-login-tap, auth-first-paint, auth-prepaint,
auth-prerender, auth-streaming-headroom (first-chunk size!), error-describes-field, auth-errors.

## Do not change
Any sign-in logic, redirects, error text mapping (lib/auth-errors.ts), dictionaries.

## Wave rules (binding)
Read node_modules/next/dist/docs before touching Next APIs. Iterate with `npx tsc --noEmit`
and single test files (`npx tsx --test tests/<name>.test.ts`); eslint must print nothing.
.env.local Supabase is PRODUCTION: any harness answers every Supabase request from a fake and
fails every non-local request before Chrome starts (own --user-data-dir, headless). No live
Anthropic calls, never /api/generate or /api/try through a server, no production page in a
browser, no cron/push/email, never push. Mutation tests: shasum backup, restore byte for byte.
