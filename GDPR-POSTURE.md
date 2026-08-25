# The GDPR posture, and the choice it forces

Turning the Meta pixel on changes what this app is under European law. It is
not a large change in code — `NEXT_PUBLIC_META_PIXEL_ID` is one environment
variable, and `lib/pixel-boot.ts` ships nothing at all without it — but it is a
change in kind: the app starts sending an identifier of a person to a third
party for advertising, and in the EEA and the UK that requires consent taken
before the first request, not disclosed after it.

This document is the choice, not the compliance. It states the two postures,
says exactly what the recommended one does not cover, and ends with a decision
the owner has to make before the traffic test starts. What ships alongside it is
the disclosure paragraph on `app/privacy/page.tsx`, which is honest under either
posture and is required under both.

## What the code actually sends

Stated plainly, because the posture question is unanswerable without it.

- The pixel loads only where there is a pixel id. Unset, the head is what it is
  today and `track` in `lib/pixel-boot.ts` logs first-party only.
- Where it loads, it fires from a short allowlist of public routes —
  `PIXEL_PAGE_VIEW_PATHS` — and never from a URL that identifies a pack.
  `pixelMaySee` is defined against `redactPath` so the two cannot drift.
- Each reported event carries the public page address, the browser's IP and
  user agent, and Meta's `_fbp` / `_fbc` cookies where they exist. The server
  copy in `lib/capi.ts` carries the same identity for the same event id.
- For a signed-in person, both halves attach Advanced Matching:
  `setPixelIdentity` in `lib/pixel-boot.ts` sends a SHA-256 hash of the email
  address and of the account id; `lib/capi.ts` sends the same two as `em` and
  `external_id`.

A hashed email is still personal data under the GDPR. It is a pseudonym, not an
anonymisation — it is sent precisely so that it can be matched to a person in
Meta's records, which is what makes it identifying.

## Posture A — geo-limit the campaigns to non-EU markets (recommended to launch)

Run the paid test only in the markets the locale strategy already points at:
Sri Lanka, India, Brazil, the rest of Latin America, the United States. That is
where the cheap CPMs are, it is where the ten-locale copy is aimed, and it means
no paid click arrives from an EEA or UK jurisdiction.

Cost: none. No code, no banner, no consent record, and no dictionary keys.

**What Posture A does not cover, stated so it cannot be assumed away:**

stydra.xyz stays public, indexed, and available in Spanish, French and German.
An organic EU visitor — a search result, a shared link, an Instagram post that
was never an advert — lands on a page where the pixel loads. If they are signed
in, Advanced Matching sends the hash of their email address to Meta, with no
consent mechanism anywhere in the product to have asked them first.

Geo-limiting the *campaigns* does not geo-limit the *site*. That is the gap,
and it is not theoretical: the locales that make the gap possible are shipped
and linked.

There are two honest ways to close it, and the owner picks one:

- **A1 — default-deny for EU-indicating visitors.** Gate the pixel's
  initialisation on a heuristic read of the visitor's browser: the IANA
  timezone their browser reports, and the `Accept-Language` header, with the
  default being *no pixel* whenever the read is uncertain. It is a heuristic
  and it will be wrong in both directions — a Berliner on a VPN, a Californian
  whose laptop is set to Europe/London — which is why the uncertain case has to
  fail towards not loading. It costs a small amount of code in the loader and
  the CAPI relay, and it costs some measurement in markets we do advertise in.
- **A2 — accept the exposure, knowingly.** Decide that a small number of
  organic EU visitors receiving the pixel is a risk the project carries at this
  stage, and record that it was decided rather than overlooked. This is a real
  option and it is what most products at this size actually do. It is only
  defensible when it is a decision; it is indefensible as an oversight, which
  is the entire reason this paragraph exists.

The one thing not on the list is doing nothing while believing Posture A
covered it.

## Posture B — a real consent mechanism (specced, not built)

Required before any EU spend. Not built today, on purpose: a banner at this
traffic level is compliance theater unless it actually gates the requests, and
one that gates them properly is a real piece of work. What it would have to do:

1. Block the pixel *before* it initialises for anyone in scope. Not hide it,
   not fire-and-forget: `preHydrationPixelScript()` must return nothing until
   consent exists, because the base snippet fetches from Meta on load.
2. Gate the server relay too. `lib/capi.ts` is the same processing by another
   transport, and a consent mechanism that only stops the browser half is a
   consent mechanism that does not work.
3. Default to denied, with reject at least as easy as accept, and no
   pre-ticked anything.
4. Keep the choice, per visitor, durably, and let it be withdrawn as easily as
   it was given — which means the withdrawal has to reach both halves.
5. Say the truth on `app/privacy/page.tsx` about all of it, and keep saying it
   when the wiring changes.

Consent under Posture B would also be the lawful basis for the Advanced
Matching hash, which is the part of this that has no other basis available.

## What ships with this document

The disclosure paragraph on `app/privacy/page.tsx` — English-only, like the
rest of that page, so it costs no dictionary keys. It names Meta, says what is
reported and from which kinds of page, names the `_fbp` and `_fbc` cookies and
the hashed email and account id, and states what is never sent: notes, uploads,
packs, flashcards, quiz answers, tutor conversations, and any address that
identifies a pack.

`tests/pixel-disclosure.test.ts` holds that paragraph to what the code sends,
so a new match key added to `lib/pixel-boot.ts` or `lib/capi.ts` cannot quietly
outrun the sentence describing it. Disclosure is not consent and does not make
Posture A2 lawful in the EEA; it is what makes the notice accurate, which is
required regardless of which posture is chosen.

## The decision line

Fill this in before the traffic test starts. Nothing above changes behavior on
its own — the pixel is inert until `NEXT_PUBLIC_META_PIXEL_ID` is set.

- Campaign geo: non-EU only (Posture A) — **yes**. The markets the ten-locale
  copy is aimed at are the cheap-CPM ones anyway, so the geo limit costs the
  test nothing.
- If yes, the organic-EU gap is closed by: **A2 — accepted, knowingly**. At
  roughly a hundred users the organic EU arrival is a handful of visits, and A1
  buys a heuristic that is wrong in both directions in exchange for losing
  measurement in the markets actually being paid for. This line is what makes
  it a decision rather than an oversight, and it is revisited the moment
  organic EU traffic stops being a handful.
- EU spend planned: **no**. Posture B is built first if that changes, and no EU
  advert runs before it does.
- Date decided: **2026-08-25**

The German locale therefore stays out of the campaign entirely, and French runs
only to CA / MA / SN, exactly as the locale table in META-ADS-RUNBOOK.md says.
