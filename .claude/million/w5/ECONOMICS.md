# Wave 5: the arithmetic

*Written 2026-09-23. Read-only audit — no source file was changed to produce it.*

Every wave before this one audited the product. This one audits the numbers:
at these prices and these limits, what has to be true for $1M, and does the
unit economics survive it?

Rules I held myself to, from the brief: every number is either derived from
code I read (file and line cited) or labelled an assumption with its basis.
Where the data does not support a point estimate, there is a range and a note
on what would resolve it.

---

## 0. Inputs, and how much to trust each one

### 0.1 Model prices — ASSUMPTION, three months stale

| model | input $/MTok | output $/MTok |
|---|---|---|
| `claude-sonnet-4-6` | 3.00 | 15.00 |
| `claude-haiku-4-5` | 1.00 | 5.00 |

**Basis:** the pricing table bundled with the `claude-api` skill in this
environment. Its own header says `cached: 2026-06-24`. Today is 2026-09-23, so
these are three months old and I did not verify them against a live price
page. **Treat every dollar figure in sections 1–3 as carrying that risk.** A 2×
error in either direction changes section 2 and changes nothing in section 5 —
the conclusion there is set by acquisition cost, which is measured in the
owner's own ad spend and does not depend on these numbers at all.

Related, from the same source and used in §1.7:

- Prompt-cache read is ~0.1× input; cache write is 1.25× (5-min TTL).
- **Minimum cacheable prefix: Sonnet 4.6 = 1,024 tokens, Haiku 4.5 = 4,096.**
  Shorter prefixes silently do not cache — no error, just
  `cache_creation_input_tokens: 0`.

### 0.2 Payment fees — ASSUMPTION, not read from code

**5% + $0.50 per transaction.** Basis: Lemon Squeezy's published
merchant-of-record rate. Nothing in the repository states a fee; the closest
is `app/upgrade/page.tsx:362`, which only notes that Lemon Squeezy is merchant
of record and adds tax on top. **Resolved by:** one look at the Lemon Squeezy
dashboard's fee line on the 2026-08-30 test transaction, which is the one real
settlement the account has.

Net revenue per payment, at that assumption:

| charge | gross | fee | net |
|---|---|---|---|
| Pro first month (LAUNCH30, 30% off) | $5.59 | $0.78 | **$4.81** |
| Pro steady month | $7.99 | $0.90 | **$7.09** |
| Max steady month | $24.99 | $1.75 | **$23.24** |
| Pro yearly (if ever enabled) | $59.99 | $3.50 | **$56.49** |

The discount is not optional: `lib/checkout.ts:267` defaults `DISCOUNT_CODE` to
`LAUNCH30` and `lib/checkout.ts:352` sets `checkout[discount_code]` on **every**
checkout the app opens. `DISCOUNT_PERCENT` defaults to 30
(`lib/checkout.ts:275`). So nobody's first month is $7.99.

`TRIAL_DAYS` is `{ free: 0, pro: 0, max: 0 }` (`lib/plan.ts:496`), so there is
no free-trial cost to model.

### 0.3 Tokens per character — MEASURED

Called Anthropic's `/v1/messages/count_tokens` endpoint (free, unbilled) on
real English prose from this repository:

| sample | chars | tokens | chars/token |
|---|---|---|---|
| `GROWTH-STRATEGY.md`, first 4,000 chars | 4,000 | 1,099 | 3.64 |
| `GROWTH-STRATEGY.md`, whole file | 5,371 | 1,455 | 3.69 |

**I use 3.67 chars/token throughout.** Two samples, not three — an earlier run
sliced the same file at 20,000 and 60,000 chars and both slices were the whole
5,371-char file, so those rows were duplicates and are not counted.

This matters once: `lib/notes-limits.ts` documents `MAX_NOTES_CHARS = 80_000`
as "~20k tokens". At the measured ratio it is **21,800 tokens**, so the
codebase's own cost estimate for a full-ceiling pack is about 9% low on the
input side.

### 0.4 Prompt sizes — MEASURED

Same endpoint, same session. The 8-token empty-request baseline is included in
the raw figures and subtracted where it matters.

| prompt | chars | tokens |
|---|---|---|
| `/api/generate` system, JSONL contract, English | 3,157 | **787** |
| `/api/generate` system, JSON contract, English | 3,001 | **775** |
| `/api/generate` system + Sinhala language instruction | — | **886** |
| `/api/try` `DEMO_SYSTEM` | 1,601 | **404** |
| `/api/chat` system, fixed prose | ~1,809 | **473** (see note) |
| `/api/quiz` system | 1,414 | **356** |
| one image at 1,568 × 1,176 (the vision ceiling) | 122 KB JPEG | **1,568** |

Note on chat: the extraction that produced 1,809 chars includes about 500
characters of template scaffolding (`${packsContext}`, the filtered rule array
and its comments) that never reaches the model. The true fixed system prose is
**340–473 tokens**; I use 400. Resolved by extracting the literal properly, or
by logging `usage` (see item 11).

The image figure is worth stating plainly: at 1,568 × 1,176 an image costs
**1,568 tokens**, not the 2,459 that a naive `(w × h) / 750` would give.
Anthropic downscales to ~1.15 megapixels before counting.

### 0.5 Funnel — MEASURED, from `META-ADS-RUNBOOK.md` §17–§19

Read from the file, not recalled:

- **₩64,037 (~$46) → 39 landing-page views → 1 registration → 0 sales** (§17).
  Lifetime spend at the last count is ₩70,028 → ~$50.
- Cost per landing-page view: **~₩1,642 ≈ $1.18**.
- Paid landing-page-view → pasted notes: **0 / 54**. Organic: **4 / 22 =
  18.2%**. Fisher p = **0.0280** — the only significant number the campaign
  produced (§17).
- Corrected lifetime base (§18): **99 accounts, 37 ever built a pack, 27 signed
  in within 30 days, 59 packs total.** Packs per person: 1→25, 2→9, 3→2, 10→1.
- §19 corrects further: **36 pack-makers, of whom 8 are the owner, his alt
  account, a comped partner, a classmate, or junk/test/temp-mail — so 28 are
  genuine prospects.** The "10-pack power user" is the owner. All three
  `plan='pro'` rows are the owner or a comp. **There has never been a paying
  customer.**
- Free is 3 packs/month with `NEXT_PUBLIC_UPGRADE_NUDGE_AT=2`, so **3 accounts
  ever hit the ceiling and 12 ever saw the offer; 0 of 12 bought** (§18).
- Won exchange rate: **₩1,392 per $1**, implied by §17's own ₩64,037 ≈ $46.

**The single most important consequence of §19: the denominator for
"pack-maker → paying customer" is 0/36. There is no measured conversion rate.
Everywhere I need one below, I use the Rule of Three 95% upper bound: 3/36 =
8.3%.** That is a ceiling on what the data permits, not an estimate of what is
true.

---

## 1. Cost per action, per model call path

### 1.0 The inventory

There are **12 model call sites**, enumerated by `tests/ai-model.test.ts:79-92`:
ten on `AI_MODEL` (Haiku 4.5, `lib/ai-error.ts:47`) and **two** on
`AI_GENERATE_MODEL` (Sonnet 4.6, `lib/ai-error.ts:61`) — `/api/generate` and
`/api/try`.

> **Finding (documentation, no code change made).** The docblock at
> `lib/ai-error.ts:44-45` says "twelve of the thirteen sites" use the short-call
> model. The test's inventory is 12 sites, 10 of them Haiku. The docblock is
> stale by one Sonnet site and one total; `lib/reminders`, which it names, no
> longer calls `anthropicFetch` at all. Cosmetic, but it is the file a future
> reader will trust for "how many expensive calls does this app make".

Every output ceiling in the app passes through
`outputTokens(englishBudget, locale)` at `lib/i18n/content-language.ts:93-95`,
which multiplies by `SCRIPT_COST_TENTHS` (line 63):

```
en 1.0   es 1.5   fr 1.5   pt 1.5   zh 1.5
de 1.8   ja 1.8   ko 2.2   hi 2.9   si 3.9
```

**Every output number below is the English one. Multiply by the column above
for any other locale.** Nothing in `lib/plan.ts` varies price by locale.

### 1.1 `/api/generate` — Sonnet 4.6, the product

Input ceiling is `MAX_NOTES_CHARS = 80_000` (`app/api/generate/route.ts:143`,
via `lib/notes-limits.ts`). Output ceiling is `outputTokens(8000, language)`
(`app/api/generate/route.ts:205`).

**Ceiling, English:**

```
input   787 (system, measured)
      + 80,000 / 3.67 = 21,798 (notes at the measured ratio)
      + ~60 (user-turn wrapper + card-count instruction)
      = 22,645 tokens x $3.00/MTok  = $0.0679
output  8,000 tokens x $15.00/MTok  = $0.1200
                                      -------
                                      $0.188 per pack
```

This corroborates the comment at `lib/rate-limit.ts:114` — "about $0.19 a pack
in English" — to within a cent, from a different direction. Good.

**Median, English — ASSUMPTION on the paste size.** I assume a 6,000-character
paste (basis: `/api/try` caps at 6,000 and was chosen as a realistic single
lecture section; `TRY_MAX_CHARS` in `lib/demo-limits.ts`) and a realistic pack
of 25 cards + ~6 steps + ~12 concepts in JSONL, about 9,000 characters out.

```
input   787 + 1,635 = 2,422 tokens x $3.00   = $0.0073
output  9,000 / 3.67 = 2,452 tokens x $15.00 = $0.0368
                                               -------
                                               $0.044 per pack
```

**So the honest range for one pack is $0.04 (typical) to $0.19 (ceiling),
English.** What would resolve the median: nothing logs input size today. See
item 11.

**The same pack in Sinhala:** `outputTokens(8000, "si") = 31,200`, so the
ceiling output cost is 31,200 × $15 = $0.468, and the ceiling pack is
**$0.536** — 2.9× English. At the median, output tokens scale by the same 3.9,
so a typical Sinhala pack is **$0.150** — 3.4× English, for the same $7.99.

### 1.2 `/api/try` — Sonnet 4.6, anonymous, no account required

`app/api/try/route.ts:273-274`: `AI_GENERATE_MODEL`,
`max_tokens: outputTokens(1300, language)`. Input capped at
`TRY_MAX_CHARS = 6000`.

```
ceiling  input  404 + 1,635 + ~20 = 2,059 x $3.00 = $0.0062
         output 1,300 x $15.00                    = $0.0195
                                                    -------
                                                    $0.026 per demo
typical  6 cards + title, ~1,100 chars out = 300 tokens
         $0.0062 + $0.0045                        = $0.011 per demo
```

**Exposure:** production runs `ANON_TRY_GLOBAL_PER_DAY=500` and
`ANON_TRY_IP_PER_HOUR=25` (§18; the code defaults at `lib/anon-quota.ts:45,122`
are 200 and 5 — **code defaults are not production**). At the ceiling that is
**$13/day, $390/month, with zero accounts and zero revenue behind it.** At
today's measured ~4 landing-page-views/day it is about **$1/month.** The gap
between those two numbers is the whole risk of `/try` being the ad destination.

### 1.3 Vision — Haiku 4.5, one function, three routes

`lib/vision-extract.ts:58-68`. `transcribeImage` passes `max_tokens: 4000`;
`transcribeScannedPdf` passes `8000` and hands the **whole PDF** to the model
as page images (`lib/vision-extract.ts:96-107`) — "roughly a vision call per
page", in the file's own words.

| path | input tokens | output (max) | typical cost | ceiling cost |
|---|---|---|---|---|
| `/api/extract-image`, `/api/try/photo` | 1,568 img + ~130 | 4,000 | **$0.005** | **$0.022** |
| `/api/extract-pdf` scan fallback, ~20 pages | ~30,000 | 8,000 | **$0.070** | $0.070 |
| `/api/extract-pdf` scan fallback, ~50 pages | ~75,000 | 8,000 | **$0.115** | $0.115 |

Page count derivation: `MAX_PDF_BYTES = 8 MB` (`lib/vision-limits.ts:39`) and a
scanned page runs 150–400 KB, so **20–55 pages**, at ~1,500 tokens each
(measured image figure, which is a floor for a PDF page since Anthropic bills
page text alongside the image). **I use $0.09 as the working figure.**

This is the most expensive Haiku call in the app by an order of magnitude, and
it is reached only when the free text-layer path fails
(`app/api/extract-pdf/route.ts:65-70`). `lib/rate-limit.ts:122-126` already
knows: "a 40-page scan is many image tokens."

`/api/try/photo` bills against a **separate** anonymous counter —
`claimDemoRead`, not `claimDemo` (`app/api/try/photo/route.ts:110`), because
"reading the photo must not spend the pack the photo is for". Correct product
decision; it means the anonymous surface has two independent cost taps, not one.

### 1.4 `/api/solve` — two Haiku vision calls, image sent twice

`app/api/solve/route.ts:131-132` (hint, `outputTokens(1000, …)`) and
`app/api/solve/route.ts:175-176` (solution, `outputTokens(2000, …)`). Both
re-send the same image block.

```
hint      1,768 in x $1 = $0.0018  +  1,000 out x $5 = $0.0050
solution  1,900 in x $1 = $0.0019  +  2,000 out x $5 = $0.0100
                                                       -------
ceiling                                                $0.019 per solve
typical (outputs ~half the ceiling)                    $0.010 per solve
```

The duplicated image is **$0.0016 per solve**. Merging the two calls would save
that and cost the product its hint-then-solution shape. **This is not a cost
problem and should not be treated as one.**

### 1.5 `/api/chat` — Haiku 4.5, the tail risk

`app/api/chat/route.ts:200-201`: `AI_MODEL`, `outputTokens(1000, language)`.
The input is rebuilt and re-sent on **every turn**:

- system prose: ~400 tokens (measured, §0.4)
- `packsContext`: up to `TUTOR_PACKS = 12` packs × `TUTOR_CARDS_PER_PACK = 15`
  cards, bounded overall by `MAX_TUTOR_CONTEXT_CHARS = 150_000`
  (`app/api/chat/route.ts:103`)
- `history`: up to `MAX_HISTORY_TURNS = 20`, bounded by the **same** 150,000
  characters (`app/api/chat/route.ts:104`)
- `message`: up to `MAX_MESSAGE_CHARS = 4,000`
- `sourceNote`: up to `SOURCE_PER_TURN_CHARS = 20_000`
  (`app/api/chat/route.ts:57`) — **dormant today, see §1.8**

| scenario | input tokens | cost/turn |
|---|---|---|
| typical (3 packs, 6 turns in, short replies) | ~3,900 | **$0.005** |
| heavy but legitimate (12 packs × 15 cards, 20 turns of history) | ~13,500 | **$0.019** |
| absolute ceiling (150k chars of packs + 150k of history) | ~83,400 | **$0.088** |

The ceiling is reachable by a client that uploads the maximum payload every
turn. `/voice-tutor` "sends whole packs" by the route's own comment
(`app/api/chat/route.ts:135`), so a legitimate heavy user with a large library
sits partway up that curve rather than at the bottom of it.

**The voice tutor costs nothing beyond these Haiku turns.** `lib/speech.ts` and
`lib/speech-recognition.ts` are browser `SpeechSynthesis` / `SpeechRecognition`;
there is no ElevenLabs, OpenAI or Whisper dependency anywhere in `lib/` or
`app/`. `lib/rate-limit.ts:120` confirms the same for podcast: "now free browser
voice — only Haiku script cost."

### 1.6 The remaining Haiku routes

Input figures are derived at 3.67 chars/token from each route's bounded fields;
output is the `max_tokens` the code sets.

| route | `max_tokens` (English) | line | in (est.) | typical | ceiling |
|---|---|---|---|---|---|
| `/api/quiz` | 3,000 | `route.ts:146` | ~1,450 | **$0.004** | **$0.017** |
| `/api/deepdive` | 2,000 | `route.ts:72` | ~2,000 | $0.012 | $0.012 |
| `/api/podcast` | 2,000 | `route.ts:83` | ~2,000 | $0.012 | $0.012 |
| `/api/study-plan` | 1,200 | `route.ts:108` | ~1,500 | $0.0075 | $0.0075 |
| `/api/grade` | 250 | `route.ts:78` | ~700 | **$0.002** | $0.002 |
| `/api/quiz-explain` | 200 | `route.ts:93` | ~600 | **$0.0018** | $0.0018 |
| `/api/extract-doc` | — | — | 0 | **$0** | $0 |
| `/api/extract-youtube` | — | — | 0 | **$0** Anthropic | $0 |

`/api/extract-doc` (`.docx`/`.pptx`) costs no model tokens at all —
`lib/rate-limit.ts:127-131` calls its limit "a burst guard only".
`/api/extract-youtube` costs no Anthropic tokens but burns a third-party
Supadata quota, which is why its paid ceilings are set by hand rather than
scaled (`lib/rate-limit.ts:143-149`). **Neither appears in any dollar figure
below, and that is correct.**

### 1.7 Prompt caching does not happen anywhere in this app

`cache_control` appears exactly twice in the entire codebase:
`app/api/generate/route.ts:208` and `app/api/try/route.ts:280`. Both are on
Sonnet 4.6, whose minimum cacheable prefix is **1,024 tokens**.

Measured: the generate system prompt is **787** tokens, and **886** even with
the longest language instruction (Sinhala) appended. The try system prompt is
**404**. **Neither breakpoint has ever produced a cache entry, in any of the
ten locales, and neither ever will at these prompt sizes.**

`app/api/generate/route.ts:86-91` already documents this for generate and puts
the forgone saving "under $0.002 a pack" — my measurement agrees (787 tokens ×
$3/MTok = $0.0024, less the cache-write premium, so ~$0.002). **`/api/try` has
no such comment.** The saving is not the point; the point is that two markers
in the source read as an optimisation and are not one.

### 1.8 Two dormant cost paths that a migration would switch on

`packs.source_text` **does not exist in production** — `lib/pack-source.ts:20-31`
says so explicitly, and `db/pack-source-text.sql` is the owner's paste that
would create it. Until it is run, two prompts are smaller than the code makes
them look:

- `/api/quiz` grounding is `""` today (`app/api/quiz/route.ts:126-128`). After
  the migration it carries up to `MAX_PACK_TEXT_CHARS - flashcards.length`
  characters — as much as ~37,500 chars ≈ **10,200 extra input tokens**, taking
  a quiz from $0.004 to **$0.014** typical.
- `/api/chat` `sourceNote` is `""` today. After the migration it carries up to
  `SOURCE_PER_TURN_CHARS = 20_000` chars ≈ **5,450 extra input tokens
  per turn**, taking a typical turn from $0.005 to **$0.010** and a heavy turn
  from $0.019 to **$0.025**.

**MIGRATION FLAG:** `db/pack-source-text.sql` is an owner paste. Running it
roughly **doubles chat's per-turn input cost and triples quiz's**. It is almost
certainly worth it — it is the difference between this product and pasting the
same notes into a free chatbot, in `lib/pack-source.ts`'s own framing — but it
should be run knowing that, not discovered afterwards. At the Pro fair-use chat
ceiling it moves the worst case by **$5.40/subscriber/month**.

---

## 2. Cost per user per month, per tier

### 2.1 What each tier actually allows

Two independent ceilings, and the binding one is the **smaller**:

- `PLAN_*_QUOTA` in `lib/plan.ts` — what the plan is *sold* as.
- `fairUseCap(route, plan)` at `lib/rate-limit.ts:162-167` —
  `paidPerMonth[tier] ?? perMonth × FAIR_USE_HEADROOM[tier]`, where
  `FAIR_USE_HEADROOM = { free: 1, pro: 3, max: 8 }` (`lib/plan.ts:250`). This
  is a hidden ceiling; nothing advertises it.

| route | free | pro | max | which binds |
|---|---|---|---|---|
| generate | 3 packs / 10 attempts | **30** | **80** | fair use (`PLAN_PACK_QUOTA` is ∞ for both paid tiers, `lib/plan.ts:166`) |
| extract | 10 | **90** | **240** | `paidPerMonth`, `lib/rate-limit.ts:126` |
| solve | **5** | **40** | 320 | plan quota for free/pro (`lib/plan.ts:180`), fair use for max |
| chat | **10** | 900 | 2,400 | plan quota for free (`lib/plan.ts:219`), fair use for paid |
| quiz | 80 | 240 | 640 | fair use (no plan quota exists) |
| grade | 2,000 | 6,000 | 16,000 | fair use (no plan quota exists) |
| quiz-explain | 600 | 1,800 | 4,800 | fair use |
| deepdive | 40 | 120 | 320 | fair use |
| study-plan | 60 | 180 | 480 | fair use |
| podcast | **0** | **0** | **7** | `PLAN_PODCAST_QUOTA`, `lib/plan.ts:193` |

Two of those deserve a second look. **Podcast's fair-use ceiling of 90/240 is
unreachable** because the plan quota is 0/0/7 — correct, and worth knowing
before anyone "fixes" the fair-use number. **`grade` and `quiz` have no plan
quota at all**, so the only thing standing between a subscriber and 6,000 grade
calls is a number nobody has ever looked at.

### 2.2 Three usage profiles

**Light Pro** — 2 packs, 10 chat turns, 1 quiz, nothing else:

```
2 x $0.044 + 10 x $0.005 + 1 x $0.004 = $0.14/month
```

**Median Pro** — ASSUMPTION, basis: §18's measured distribution says 25 of 37
pack-makers built exactly one pack *ever*, so a paying subscriber is by
definition well above that. I model 6 packs, 60 chat turns, 4 quizzes, 2
solves, 2 photo extracts, 1 scanned PDF, 20 graded cards, 10 quiz explanations,
2 deep dives, 1 study plan:

```
packs         6 x $0.044 = $0.264
chat         60 x $0.005 = $0.300
extract-pdf   1 x $0.090 = $0.090
grade        20 x $0.002 = $0.040
solves        2 x $0.010 = $0.020
quizzes       4 x $0.004 = $0.017
extract-img   2 x $0.008 = $0.016
deepdive      2 x $0.012 = $0.024
quiz-explain 10 x $0.0018 = $0.018
study-plan    1 x $0.0075 = $0.008
                            ------
                            $0.80/month
```

**Full fair-use Pro** — every route at its binding ceiling, English, chat at the
heavy-but-legitimate $0.019 rather than the $0.088 abuse ceiling:

```
chat          900 x $0.019 = $17.10   <-- 32%
grade       6,000 x $0.002 = $12.00   <-- 22%
extract        90 x $0.090 =  $8.10   <-- 15%
generate       30 x $0.188 =  $5.64
quiz          240 x $0.017 =  $3.96
quiz-explain 1,800 x $0.0018 = $3.24
study-plan    180 x $0.0075 = $1.35
deepdive      120 x $0.012 =  $1.44
solve          40 x $0.019 =  $0.76
podcast                       $0.00
                              ------
                              $53.59/month
```

**Full fair-use Max**, same method: generate $15.04 + extract $21.60 + solve
$6.08 + chat $45.60 + quiz $10.56 + quiz-explain $8.64 + deepdive $3.84 +
study-plan $3.60 + grade $32.00 + podcast $0.08 = **$147.04/month**.

### 2.3 Gross margin

| tier | net revenue/mo | light | median | full fair-use |
|---|---|---|---|---|
| Pro, steady | $7.09 | $0.14 → **98%** | $0.80 → **89%** | $53.59 → **−656%** |
| Pro, first month | $4.81 | 97% | 83% | −1,014% |
| Max, steady | $23.24 | $0.14 → 99% | ~$1.60 → **93%** | $147.04 → **−533%** |

**The honest reading: at real usage this is an 89–93% gross margin software
business. The negative column is tail risk that has never fired** — §18 says
only 3 accounts in the product's life have ever hit even the free 3-pack quota.
The ceilings are insurance, not a cost forecast.

### 2.4 Exactly how many packs turn a tier negative

Packs only, nothing else, against net revenue:

| tier & locale | break-even packs | fair-use cap | can packs alone go negative? |
|---|---|---|---|
| Pro steady, English ($7.09 ÷ $0.188) | **37.7** | 30 | **No** — $5.64 at the cap, $1.45 of headroom |
| Pro **first month**, English ($4.81 ÷ $0.188) | **25.6** | 30 | **Yes, at 26 packs** |
| Pro steady, Sinhala ($7.09 ÷ $0.536) | **13.2** | 30 | **Yes, at 14 packs** — $16.08 at the cap, margin −127% |
| Pro steady, Korean ($7.09 ÷ $0.414) | 17.1 | 30 | Yes, at 18 |
| Max steady, English ($23.24 ÷ $0.188) | 123.6 | 80 | No — $15.04 at the cap |
| Max steady, Sinhala ($23.24 ÷ $0.536) | **43.4** | 80 | **Yes, at 44 packs** — $42.88 at the cap, margin −84% |

> **Finding.** `lib/rate-limit.ts:114-117` claims the scaled ceilings "keep a
> subscriber who hits theirs under what their first, discounted month pays."
> At the measured $0.188: 30 × $0.188 = **$5.64** against a first discounted
> payment of **$5.59**. The claim fails by **5 cents gross and by $0.83 net of
> the payment fee.** It is right to within 1% and wrong at the margin — which
> is worth writing down precisely because the comment reads as a proof and is
> not one.

> **Finding, larger.** `SCRIPT_COST_TENTHS` (`lib/i18n/content-language.ts:63`)
> makes Sinhala output 3.9× English, Hindi 2.9×, Korean 2.2×. `PRICE_USD`
> (`lib/plan.ts:389`) is one number for all ten locales. **If the Sinhala
> influencer channel works, it delivers the worst-margin subscribers in the
> product**, and a Sinhala Pro subscriber at the pack ceiling costs $16.08
> against $7.09 of net revenue. That is a pricing decision nobody has made yet.

### 2.5 The free tier

Per free account, per month, everything at its ceiling:

```
grade       2,000 x $0.002  = $4.00
generate       10 x $0.188  = $1.88   (10 attempts; only 3 packs can be saved)
quiz           80 x $0.017  = $1.32
quiz-explain  600 x $0.0018 = $1.08
extract        10 x $0.090  = $0.90
study-plan     60 x $0.0075 = $0.45
deepdive       40 x $0.012  = $0.48
chat           10 x $0.019  = $0.19
solve           5 x $0.019  = $0.10
                              ------
                              $10.40/month
```

**A free account's worst case costs more than a Pro subscription's net
revenue.** But the measured cost is nothing like that: §18 gives **59 packs
across 99 accounts lifetime** — 0.6 packs per account, ever — so the measured
mean is about **$0.03 of pack cost per account for the life of the product**,
and realistically under $0.20 per account once chat and quizzes are added.

**Free is not a cost problem today and will not become one until roughly 700
active free accounts exist** ($10.40 × 700 ≈ $7,280/month worst case; the
realistic figure at 700 accounts is more like $140/month). Note also
`FIRST_PACK_TERMS` in `lib/plan.ts`: a new account's first pack is built at
Pro's 25 cards regardless of plan, so the first pack a free user makes is the
most expensive one they will ever get.

---

## 3. What it costs to acquire one paying user

### 3.1 Measured

- **$46 per registration.** ₩64,037 for exactly one `complete_registration`
  (§17, confirmed independently against Meta's own books per §19's
  predecessor note).
- **$1.18 per landing-page view** (₩1,642).
- **Cost per paying user: undefined.** ₩70,028 ≈ $50 has produced zero sales.
  The only statement the data supports is **"more than $50."**

### 3.2 Bounded, using the 95% upper bounds our own data permits

Chaining the measured stages with Rule-of-Three ceilings where there is no
measurement:

```
paid LPV -> registration      1/39  = 2.6%   (measured)
registration -> pack-maker    28/99 = 28.3%  (measured, genuine accounts only)
pack-maker -> paying          0/36  -> 8.3%  (95% UPPER BOUND, not a rate)
                                      ------
visitor -> paying             0.061% at the ceiling of what the data allows
```

At $1.18/visitor that is **$1,935 per paying user at the most optimistic
reading of our own numbers.**

Using an industry figure instead of our own: §17 states cold paid social
realistically converts visitor→paid at 0.5–1%. At $1.18/visitor that gives
**CAC = $118–$236**.

### 3.3 The number that has to be beaten

```
LTV = (net revenue - COGS) x lifetime months
    = ($7.09 - $0.80) x 10 months            = $62.90
```

Lifetime is an **ASSUMPTION**: 10 months, i.e. ~10%/month churn, the ordinary
consumer-subscription range. Stydra has **zero churn data** — §19 records that
`unsubscribed` is NULL for all 99 rows, which means nobody has ever
unsubscribed and also that nobody has ever subscribed. There is nothing to
measure.

A viable subscription business wants **LTV/CAC ≥ 3**:

```
maximum affordable CAC = $62.90 / 3 = $21
```

| CAC source | figure | vs the $21 ceiling |
|---|---|---|
| Measured cost per *registration* | $46 | **2.2× over, before any registration→paid loss** |
| Industry 0.5–1% visitor→paid | $118–$236 | 5.6–11× over |
| Our own data at its 95% upper bound | $1,935 | 92× over |

**Even if 100% of registrations converted to paying subscribers, Meta at the
measured $46 per registration would still be 2.2× above the maximum a $7.99
subscriber can carry.**

At 20 months of lifetime instead of 10, the ceiling rises to $42 — still below
the measured $46, and still assuming a 100% registration→paid rate that has
never been observed anywhere.

---

## 4. The arithmetic of $1M ARR

### 4.1 How many subscribers

| composition | ARR per subscriber | subscribers for $1M gross | for $1M **net of fees** |
|---|---|---|---|
| Pro only, monthly | $95.88 | **10,430** | 11,754 |
| Max only, monthly | $299.88 | **3,335** | 3,586 |
| 85% Pro / 15% Max | $126.48 | **7,907** | 8,761 |
| Pro yearly only ($59.99) | $59.99 | **16,670** | 17,702 |
| Pro at $19.99, monthly | $239.88 | **4,169** | 4,442 |

The 85/15 mix is an **ASSUMPTION** (basis: consumer SaaS top-tier take rates
typically run 10–20%). Stydra has no evidence for any mix: §19 confirms all
three `plan='pro'` rows are the owner or a comp.

**Yearly billing makes the required headcount 60% larger for the same ARR.**
That is the trade it asks for, and §5 works out when it is worth taking.

### 4.2 The funnel behind 10,430 Pro subscribers

Using measured stage rates and the 8.3% ceiling on the last stage:

```
subscribers needed                             10,430
registrations at 8.3% reg->paid (95% UB)      125,663
at the measured $46 per registration       $5,780,000 of ad spend
```

**$5.78M of Meta spend to build $1M of ARR**, at the most generous reading of
our own conversion data. Put differently: 10,430 / 0.00061 = **17.1 million
paid visitors**, at $1.18 each.

Under the industry figure instead (1% visitor→paid, $118 CAC):

```
10,430 x $118                              = $1,230,000 of spend
their first-year gross revenue             = $1,000,000
their first-year net of fees               =   $888,000
minus COGS (10,430 x $0.80 x 12)           =    $93,000
first-year contribution                    =   $795,000
```

**Spend exceeds first-year contribution by $435,000, and that is before a
single month of churn.** At 10%/month churn only 28% of a cohort survives to
month 12, so the cohort never pays back at all.

### 4.3 What would have to be true

For paid acquisition to work at $7.99 you need **both** of:

1. **Cost per registration ≤ $10** — a 4.6× improvement on the measured $46.
   Not impossible: §17 shows the measured figure was produced by an ad set
   targeting age 18–65 with `advantage_audience: 1`, optimising for a `LEAD`
   event that has fired zero times in the campaign's life. A correctly
   configured ad set could plausibly do several times better. **It has not been
   demonstrated.**
2. **Registration → paying ≥ 20%** — against a measured 0/36 with a 95% upper
   bound of 8.3%. This is the harder one, and nothing in the funnel data
   suggests it.

Both together give CAC = $50, which still exceeds the $21 ceiling at 10-month
lifetime and only clears a $42 ceiling if lifetime doubles.

### 4.4 Monthly net-new subscribers, for 1 / 3 / 5 years

To 10,430 Pro subscribers, **ignoring churn**:

| horizon | net-new subscribers per month |
|---|---|
| 1 year | **869** |
| 3 years | **290** |
| 5 years | **174** |

**With churn, the horizon stops mattering.** At 8%/month churn the steady-state
subscriber count for gross adds *G* is *G* / 0.08, so holding 10,430 requires
**834 gross adds every month, forever** — in year 1 or in year 50. At 5%/month
churn it is 522/month; at 12% it is 1,252/month. **Churn sets the number, not
the ramp.** Any plan that reaches $1M and then relaxes is arithmetically
impossible.

Against that: the product has produced **99 accounts in its entire life** and
**0 subscribers**. Even generously assuming 10 registrations/month and the 8.3%
ceiling, that is **0.83 subscribers/month — about 1,000× short of 834.**

---

## 5. The verdict

**At $7.99/month a Stydra subscriber can carry at most about $21 of acquisition
cost, and Meta has so far cost $46 to produce a single registration — so $1M
ARR is not reachable through paid acquisition at current pricing, and the
binding constraint is the price, not the cost of the AI.**

The second half of that sentence is the part worth sitting with. At realistic
usage the product runs an **89% gross margin** — $0.80 of model cost against
$7.09 of net revenue. **The AI is not expensive. The customer is.** Nothing in
sections 1–2 is the reason this business has no revenue.

What follows is ranked by how much each lever moves the arithmetic, not by how
easy it is.

### 5.1 Different customer — schools and teachers

One teacher with 30 students at $3/student/month = **$90/month = $1,080/year**.

```
$1M ARR = 926 classrooms   (vs 10,430 individual Pro subscribers)
allowable CAC at LTV/CAC = 3 and a 24-month school lifetime:
  ($90 - $24 COGS) x 24 / 3 = $528 per classroom
```

**This is the only lever that moves the required headcount by an order of
magnitude,** and it raises the allowable CAC from $21 to $528 — a number that
outbound email, a conference table and a single teacher conversation can
actually hit. It is also the most expensive to build.

**OWNER:** a new Lemon Squeezy product. **MIGRATION:** a teacher→roster table
is a `db/` paste. Do not build either until one teacher has said yes out loud.

### 5.2 Higher price

```
Pro $7.99 -> $19.99
  net/month                $7.09 -> $18.49
  LTV at 10 months         $62.90 -> $177.50
  allowable CAC (LTV/CAC 3)   $21 -> $59
  subscribers for $1M      10,430 -> 4,169
```

**This is the single highest-leverage change in the document**: it nearly
triples the CAC the business can carry and cuts the required headcount by 60%,
and it is one field in Lemon Squeezy plus one constant at `lib/plan.ts:391`.

The usual objection is demand elasticity. **With zero paying customers there is
no evidence anyone will pay $7.99 either**, so there is nothing to lose that is
currently being earned. The real risk is that $19.99 is wrong for a student
audience and the right answer is a classroom price (§5.1) rather than a higher
consumer price. Both point away from $7.99.

### 5.3 Annual billing

`PRICE_YEARLY_USD = 59.99` already exists (`lib/plan.ts:407`) and
`lib/checkout.ts:58-62` already draws the option — but only when
`NEXT_PUBLIC_CHECKOUT_PRO_YEARLY` holds a Lemon Squeezy variant URL, which is
**a new env var** and **an OWNER action**. Today `YEARLY_AVAILABLE` is false and
no yearly option appears anywhere.

```
annual net    $56.49 collected once
monthly net    $7.09 x expected lifetime
break-even at  $56.49 / $7.09 = 7.97 months
```

**Annual billing pays off if the average monthly subscriber would have churned
before month 8 — i.e. at monthly churn above roughly 12%.** Below that it
trades ARR for cash. It also removes 11 months of churn risk on every sale and
turns a 17-month CAC payback into a single payment, which matters much more
when CAC is $118 than when it is $21.

Verdict: **worth enabling, but as a cash-flow instrument, not as a growth
lever.** It makes the $1M headcount 60% worse (§4.1).

### 5.4 Cheaper model on some paths

`/api/generate` must stay on Sonnet 4.6 — it *is* the product, and at $0.044
typical it is not the problem.

`/api/try` is the only other Sonnet path. Moving it to Haiku 4.5 takes a demo
from $0.026 to $0.0088 and the worst-case daily exposure at the production
500/day cap from **$13/day to $4.40/day** ($3,100/year of avoided worst case;
**$25/year** at today's actual traffic).

**I do not recommend doing this.** §18 records the decision to point AD 4 at
`/try` rather than `/`, on the reasoning that 27 of 27 paid visitors landed and
made zero packs because the account wall sits in front of the value. **The demo
is the pitch.** Degrading it to save $25/year at current volume trades the one
asset the ad spend is buying against a rounding error.

The genuine item on this axis is §1.7: two `cache_control` markers that cannot
fire. Worth $0 and worth fixing anyway so nobody budgets a saving that does not
exist.

### 5.5 Usage ceilings

Pro's worst case is $53.59/month against $7.09. Three routes are **69%** of it:

```
chat     $17.10   cap 900 turns/month   (30/day)
grade    $12.00   cap 6,000 calls/month (200/day)
extract   $8.10   cap 90 scans/month    (3/day)
```

Halving all three (items 2–4 in §6) takes Pro's ceiling to **$30.04** and Max's
from $147 to about **$84**. None of it is realised cost today — no account has
ever approached any ceiling — so **this is insurance against a bad actor and
against the day the product works, not a saving.**

The number worth writing down: at 10,430 subscribers, $23.55/subscriber/month
of avoided tail risk is **$2.95M/year of worst case removed.** That is
theoretical. The realised saving today is **$0**.

### 5.6 Different channel

The only measured positive signal in the entire campaign is that **organic
converts and paid does not**: 4/22 (18.2%) organic landing-page-view→paste vs
0/54 paid, Fisher **p = 0.0280** (§17). Organic also costs $0.

§19: 28 genuine pack-makers already in the database were emailed on
2026-09-13. At the 8.3% ceiling that is **0–2 sales**. Not $1M. But it is the
only channel with evidence behind it, and it is free.

**Ranked honestly, the order is: price (§5.2) and customer (§5.1) change the
arithmetic; channel (§5.6) is the only thing with measured evidence; ceilings
(§5.5) and model choice (§5.4) change nothing that is currently happening.**

---

## 6. Items

Each one states what to change, where, what the number becomes, what it is
worth per year, and whether it needs the owner, a migration, or a new env var.

---

**1. Raise Pro from $7.99 to $19.99.**
*Change:* `PRICE_USD.pro` at `lib/plan.ts:391`, and the variant price in Lemon
Squeezy. Also check `PRICE_YEARLY_USD` (`lib/plan.ts:407`) stays a sensible
ratio.
*Number:* subscribers for $1M ARR 10,430 → **4,169**; allowable CAC $21 → **$59**;
net revenue/month $7.09 → $18.49.
*Worth:* the difference between an impossible CAC target and a hard one.
*Flags:* **OWNER** (Lemon Squeezy price). No migration, no env var.
*Caveat:* prices the product has never sold at either way. This is not a
revenue increase, it is a change to what acquisition is allowed to cost.

---

**2. Cut `grade` from 2,000/month to 400.**
*Change:* `LIMITS.grade.perMonth` at `lib/rate-limit.ts:147`.
*Number:* Pro ceiling 6,000 → 1,200 calls, **$12.00 → $2.40**. Max 16,000 →
3,200, **$32.00 → $6.40**.
*Worth:* $9.60/Pro/month and $25.60/Max/month of tail risk. 400/month is 13
graded cards a day — above any real study session.
*Flags:* none. No migration, no env var, no owner.

---

**3. Cut `chat` from 300/month to 150.**
*Change:* `LIMITS.chat.perMonth` at `lib/rate-limit.ts:145`.
*Number:* Pro ceiling 900 → 450 turns, **$17.10 → $8.55**. Max 2,400 → 1,200,
**$45.60 → $22.80**.
*Worth:* $8.55/Pro/month of tail risk. 450 turns/month is 15/day.
*Flags:* none.
*Caveat:* chat is described at `app/api/chat/route.ts:64` as "the headline Pro
feature". Halving its hidden ceiling is safe at today's usage and is the first
thing to revisit if a real power user ever appears.

---

**4. Cut `extract` paid ceilings from 90/240 to 30/80.**
*Change:* `LIMITS.extract.paidPerMonth` at `lib/rate-limit.ts:126`.
*Number:* Pro **$8.10 → $2.70**, Max **$21.60 → $7.20**.
*Worth:* $5.40/Pro/month and $14.40/Max/month. 30 scanned PDFs a month is one a
day.
*Flags:* none.

---

**5. Do NOT move `/api/try` to Haiku.**
*Change that was considered:* `AI_GENERATE_MODEL` → `AI_MODEL` at
`app/api/try/route.ts:273`.
*Number:* demo cost $0.026 → $0.0088; worst-case daily exposure $13 → $4.40.
*Worth:* **$25/year at today's traffic**, $3,100/year only if `/try` ever runs
at its 500/day cap.
*Recommendation: no.* `/try` is the ad destination per §18 and the demo is the
pitch. Listed so the option is on the record as considered and declined.

---

**6. Remove or annotate the dead cache marker in `/api/try`.**
*Change:* delete `cache_control: { type: "ephemeral" }` at
`app/api/try/route.ts:280`, or copy the explanation that
`app/api/generate/route.ts:86-91` already carries.
*Number:* `DEMO_SYSTEM` measures **404 tokens** against Sonnet 4.6's
**1,024-token** minimum cacheable prefix. No cache entry has ever formed.
*Worth:* **$0/year.** It is worth doing so that the next person costing this
app does not budget a saving that cannot occur.
*Flags:* none.

---

**7. Decide what a non-Latin locale costs.**
*Change:* either a locale-aware price (a new Lemon Squeezy variant, **OWNER**),
or cap the generate budget — e.g. `Math.min(outputTokens(8000, lang), 16000)`
around `app/api/generate/route.ts:205`, which leaves every English pack byte-for-byte
identical and halves the Sinhala worst case.
*Number:* Sinhala ceiling pack **$0.536 → $0.240**; a Sinhala Pro subscriber at
the 30-pack cap **$16.08 → $7.20**, i.e. from −127% margin to roughly break-even.
*Worth:* the entire margin of the Sinhala channel, if that channel works.
*Flags:* no migration, no env var for the cap version; **OWNER** for the
pricing version.
*Caveat:* the cap **changes output quality for non-Latin locales** — it is a
shorter pack, not a cheaper one. Ship it behind a measurement, not blind.

---

**8. Turn on annual billing.**
*Change:* set `NEXT_PUBLIC_CHECKOUT_PRO_YEARLY` to a Lemon Squeezy yearly
variant URL. `lib/checkout.ts:58-62` draws the option the moment it is set;
`PRICE_YEARLY_USD = 59.99` at `lib/plan.ts:407` is already the copy.
*Number:* $56.49 net collected once vs $7.09/month. Break-even at **7.97
months** of monthly lifetime.
*Worth:* positive only if monthly churn exceeds ~12%. Costs 37% of ARR per
subscriber and raises the $1M headcount from 10,430 to 16,670.
*Flags:* **NEW ENV VAR** (`NEXT_PUBLIC_CHECKOUT_PRO_YEARLY`) and **OWNER**
(Lemon Squeezy variant). No migration.

---

**9. Model a classroom tier — but not yet.**
*Change:* a new Lemon Squeezy product and a teacher→roster concept.
*Number:* $1M ARR = **926 classrooms** at $90/month, vs 10,430 individuals.
Allowable CAC per classroom ≈ **$528**.
*Worth:* the only lever in this document that makes $1M a number a
one-person company could plausibly reach.
*Flags:* **OWNER** (new product) **and MIGRATION** (`db/` is owner pastes).
*Recommendation:* do not build until one teacher has said yes. The measured
evidence for classroom demand is currently zero.

---

**10. Verify the two price assumptions before acting on 1–9.**
*Change:* none in code. Read the live Anthropic price page and the Lemon
Squeezy fee line on the 2026-08-30 settlement.
*Number:* the model prices here are from a table cached **2026-06-24** (§0.1)
and the 5% + $0.50 fee was never read from code (§0.2).
*Worth:* a 2× error in either moves every figure in §1–§3 and **changes nothing
in §5**, which rests on ad spend the owner paid in won.
*Flags:* none.

---

**11. Log `usage` at the one chokepoint, so §1 stops being derived.**
*Change:* every one of the 12 call sites goes through `anthropicFetch` in
`lib/ai-error.ts`. Logging `response.usage` there — `input_tokens`,
`output_tokens`, `cache_read_input_tokens` — turns the median-pack figure from
an assumption into a measurement.
*Number:* the largest unresolved uncertainty in this document is the median
paste size, which sets whether a pack costs $0.04 or $0.19 — a **4.3× range**
on the single biggest per-action cost in the app.
*Worth:* not dollars; it is the difference between §2 being an estimate and
being a fact.
*Flags:* **no migration and no env var if it logs to stdout** (Vercel runtime
logs are already readable from this machine). An `api_usage.tokens` column
*would* be a migration — do the stdout version first.
*Caveat:* `response.usage` is only readable on non-streaming responses without
extra work; `/api/generate` and `/api/try` stream, so those two need the
`message_delta` event's usage rather than the response body.

---

**12. Cancel Lemon Squeezy subscription 2483027. OWNER.**
*Change:* none in code.
*Number:* **$7.99/month**, possibly still billing.
*Basis:* §19 — the subscription sits on the owner's own school account, was
created by the 2026-08-30 self-test, and has never expired. It is the only
confirmed *outflow* to Lemon Squeezy in this entire file, and it is one of the
three `plan='pro'` rows that make the database look like it has customers.
*Worth:* $95.88/year, and a database whose paid-plan count means what it says.

---

## 7. What I could not resolve

| question | why it is open | what would close it |
|---|---|---|
| Median paste size | nothing logs input length | item 11 |
| Real churn | nobody has ever subscribed | one paying customer, then 3 months |
| registration → paying rate | measured 0/36 | ~36 more pack-makers, or 3 sales |
| Pro / Max mix | all `plan='pro'` rows are owner or comp (§19) | two real sales |
| Model list prices | table cached 2026-06-24 | item 10 |
| Lemon Squeezy fee | never read from code | item 10 |
| Scanned-PDF page count | derived from an 8 MB cap | item 11 |
| Whether `/try` demand exists at 500/day | measured traffic is ~4/day | AD 4 running |

Nothing in section 5 depends on any row of that table. The verdict rests on
₩70,028 of the owner's own spend and a $7.99 price tag, and both of those are
known exactly.
