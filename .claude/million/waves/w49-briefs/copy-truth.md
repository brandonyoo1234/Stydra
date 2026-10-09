# copy-truth — Korean particle placeholders, a Hindi double negative, and "about 8 seconds" on the first screen of a new account

## Problem (verified by grep on main)
A. lib/i18n/dictionaries/ko.ts prints both particle forms in five live strings:
 :34 languageLoadFailed "{language}을(를) 불러오지 못했습니다."
 :813 fileTooLarge "“{name}”이(가) 너무 큽니다..."
 :934 resetEmailSent "{email}(으)로 비밀번호 재설정 메일을..."
 :1296 noWeakSpotsSub "공부하면서 {hard}(으)로 평가한 카드는..."
 :1651 photoTooBig "{name}은(는) {size}이고..."
B. hi.ts:1201 clearedSub "...कोई भी अभी {hard} पर नहीं है" with {hard} = "याद नहीं" prints a double negative with the label unmarked.
C. dashboard.emptyBody says "in about 8 seconds" in all ten locales (en.ts:840, ko.ts:650, si.ts:624, hi.ts:615, es/fr/de/pt.ts:618, ja.ts:599, zh.ts:598), drawn at app/dashboard/page.tsx:1513 for an account with no packs. Every public page and the reminder mail say 20 (en.ts:201, 267, 411, 2424-2425).

## Who / cost
A/B: a template placeholder left in a sentence is the clearest machine-translation tell; four of five sit on failure or account screens, and Korea is the owner's home market. C: every new signup that reaches the dashboard before a pack reads a promise 2.5x faster than the one that brought them in.

## Fix (string values only; placeholders unchanged)
ko: reword so no particle depends on the variable (the pattern w48 used for the paywall headline):
 languageLoadFailed -> "{language} 언어를 불러오지 못했습니다."
 fileTooLarge -> "“{name}” 파일이 너무 큽니다. ..." (rest as is)
 resetEmailSent -> "{email} 주소로 비밀번호 재설정 메일을 보냈습니다. ..."
 noWeakSpotsSub -> "공부하면서 {hard} 버튼을 누른 카드는 모두 여기에 자동으로 모여, ..." (see the wording clearedSub at :1297 uses)
 photoTooBig -> "{name} 파일은 {size}이고, ..."
hi clearedSub: put the label in quotes and drop the second negative, e.g. "आपने जिन कार्डों को रेट किया है, उनमें से किसी पर अभी \"{hard}\" का निशान नहीं है। पढ़ते समय किसी कार्ड को \"{hard}\" रेट करें और वह यहाँ आ जाएगा।"
emptyBody: change the number 8 to 20 in all ten dictionaries, nothing else in the sentence.

## Owned files
The ten dictionaries (these value edits only; no key added, so HANDOFF-CONVERSION.md's count does not move), tests/no-particle-placeholders.test.ts (new), tests/claims-match-product.test.ts (add one test).

## Tests that must fail on main
- no-particle-placeholders: walk every string leaf of all ten dictionaries; fail on 은(는), 이(가), 을(를), (으)로, 와(과), (이), and on "(s)", "(e)s", "(es)", "(n)", "(en)" glued to a word. es.ts "Compañero/a" is a normal gendered form: do not flag slashes. Mutant per ko key (put one back) -> red.
- claims-match-product: dashboard.emptyBody in every locale quotes the same number of seconds as that locale's landing eyebrow (en.ts:201 and its siblings). Mutant: 8 back in one locale -> red.
Run tests/i18n.test.ts (parity, placeholders, SENT_VARS) and tests/voice-tutor-opens-tutor.test.ts; tsc 0.

## Before / after
grep counts before (5 pairs in ko, ten "8") and after (0, ten "20"). Harness read at ko 320: the weak-spots empty state and a refused oversized file show no parentheses, scrollWidth 320; dashboard with zero packs shows 20 in en and ko.
Say in your report that no Korean or Hindi speaker has read the new lines.

## Do not
- Edit any source file outside "Owned files" (the ten dictionaries are shared: add keys beside your namespace, never at the end of the file, and touch no other line).
- Print secrets, hit production, call a model, trigger the cron, send mail or push, or push to git. Harness = next start against your fake Supabase with the kill switch, headless installed Chrome with its own --user-data-dir.
- Mutation-test with a shasum backup, restore byte-for-byte. Gate before done: tsc 0, eslint silent, build 87/87 (NODE_OPTIONS=--max-old-space-size=3072), STYDRA_GATE=1 npm test.
- If you add dictionary leaves: all ten locales, and move the key count in HANDOFF-CONVERSION.md (main says 1,651; tests/docs.test.ts checks it) by exactly your number; report "leaves added: N" so the integrator can sum.
