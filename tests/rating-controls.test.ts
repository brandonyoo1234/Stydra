/**
 * A rating control is a claim that the rating will be counted.
 *
 * Everything downstream of a press — the daily review, the due button, the
 * weak-spots journal, the unseen tile, the "N hard" line — is counted by
 * lib/review-queue.ts, and that module drops a card with a blank side. It has
 * to: `coerceStoredCards` keeps a card the student cleared in its slot, because
 * `card_progress` rows address a card by index and closing the gap would
 * re-point a whole history by one. So the rating a half-card is given is
 * written to the database and then read by nothing.
 *
 * The pack screen's card grid offered exactly that. Flip a card whose answer
 * has been edited to nothing and three rating buttons appeared under a blank
 * face; press one and the grid printed "Last rated Hard" while the stats line,
 * the weak-spots button and the study-plan chart on the same screen all said
 * the card had never been rated at all.
 *
 * So the rule, over the whole tree rather than over the screens that exist
 * today: **every rating control is drawn for a card the schedule would accept**.
 * A control site can carry that two ways, and this file will take either —
 *
 *   - the control is drawn under a condition that asked `isStudyable`, or
 *   - every place in the tree that renders that component deals it cards that
 *     came out of a review-queue function which has applied the rule.
 *
 * "Under a condition that asked" and not "in a component that asks": a screen
 * that computes the answer and then draws the buttons anyway has asked and not
 * listened, and that reads on the student's side exactly like never asking. So
 * the answer has to be in the guard the control hangs off.
 *
 * And a component that carries the rule itself carries it for everything it
 * says about that card's rating, not just the buttons — the rating it draws
 * back and the sentence inviting a press are claims about the same thing, and
 * a screen holding two answers at once is the defect whether or not the second
 * one is pressable.
 *
 * Nothing here is a list. The rating words come from `EASES`; the functions
 * that count as having applied the rule are computed from review-queue's own
 * call graph, so a fifth list function is vouched for the day it is written and
 * a sixth that forgets the check is not; the components are whatever draws a
 * control; and their render sites are found by sweeping the tree. A screen
 * added next month is in this sweep on the day it lands.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { blockEnd, closeParen, guardsAt, skipString, sources, src, tag, typeArgsEnd } from "./source-scan";
import { withoutComments } from "./strip-comments";
import { EASES } from "../lib/spaced-repetition";

const QUEUE_MODULE = "lib/review-queue.ts";
const PREDICATE = "isStudyable";

/**
 * The tree, comment-free.
 *
 * Stripped because every claim this file makes is about code that runs. The
 * queue module's docblocks name its own functions in prose and the pack
 * screen's explain, at length, which cards its overlays are dealt — a scan
 * counting those would report a rule as kept by the sentence describing it.
 */
const TREE: [string, string][] = sources().map(([rel, raw]) => [rel, withoutComments(raw)]);

/** A rating word pressed into a call: `rate("hard")`, `onRate(i, "easy")`. */
const RATING_ARG = new RegExp(`[(,]\\s*"(?:${EASES.join("|")})"\\s*[,)]`);

/**
 * Where each `<button …>` opening tag starts, and the tag itself.
 *
 * Through `tag` rather than `/<button[^>]*>/`: the `>` of an arrow function in
 * an `onClick` ends that regex a few characters in, and the rating word this
 * file is looking for is on the far side of it. A scan that stops there finds
 * no rating controls anywhere and passes.
 */
function buttonTags(code: string): [number, string][] {
  const out: [number, string][] = [];
  for (const m of code.matchAll(/<button\b/g)) out.push([m.index, tag(code, m.index)]);
  return out;
}

/** The buttons that hand a rating to something. */
function ratingControls(code: string): number[] {
  return buttonTags(code).filter(([, t]) => RATING_ARG.test(t)).map(([at]) => at);
}

/**
 * Where a top-level function's body opens, given the `)` closing its
 * parameters.
 *
 * Not the next `{`. `studyableCards` is declared `): { question: string;
 * answer: string; cardIndex: number }[] {` and the next `{` is its return type
 * — take that as the body and the function reads as three fields long, so the
 * `isStudyable` two lines further down is not in it and the list stops counting
 * as one that applies the rule. A top-level body is the one that closes on a
 * `}` in the first column; a type written inline closes on the same line it
 * opened, so it is stepped over whole.
 */
function bodyBrace(code: string, from: number): number {
  for (let i = from; i < code.length; i++) {
    const c = code[i];
    if (c === '"' || c === "'" || c === "`") { i = skipString(code, i); continue; }
    if (c !== "{") continue;
    const end = blockEnd(code, i);
    if (code[end - 2] === "\n") return i;
    i = end - 1;
  }
  return -1;
}

/** Every top-level `function Name` in a file, with the span of its body. */
function topFunctions(code: string): { name: string; from: number; to: number }[] {
  const out: { name: string; from: number; to: number }[] = [];
  for (const m of code.matchAll(/^(?:export )?(?:default )?function ([A-Za-z_$][\w$]*)/gm)) {
    let i = m.index + m[0].length;
    // A generic's `<…>` can hold a `(` of its own, and holds `{}` in this tree.
    if (code[i] === "<") i = typeArgsEnd(code, i);
    const open = code.indexOf("(", i);
    if (open < 0) continue;
    const brace = bodyBrace(code, closeParen(code, open));
    if (brace < 0) continue;
    out.push({ name: m[1], from: brace, to: blockEnd(code, brace) });
  }
  return out;
}

/** The component a position is drawn by — the innermost body containing it. */
function owner(code: string, at: number): { name: string; from: number; body: string } | null {
  const holding = topFunctions(code).filter((f) => f.from < at && at < f.to);
  const f = holding[holding.length - 1];
  return f ? { name: f.name, from: f.from, body: code.slice(f.from, f.to) } : null;
}

/**
 * The review-queue functions that have applied the rule, directly or through
 * another one that has.
 *
 * Computed rather than listed. Every list in that module used to write the
 * blank-side check out for itself, four copies of one sentence; they go through
 * `isStudyable` now, and this walks out from it. A new list function that skips
 * the check is not in this set, so a deck built from it does not vouch for the
 * control it feeds — which is the only reason to compute it instead of naming
 * the four that exist today.
 */
function vouchedNames(): Set<string> {
  const code = withoutComments(src(QUEUE_MODULE));
  const bodies = topFunctions(code).map((f) => [f.name, code.slice(f.from, f.to)] as const);
  const out = new Set<string>();
  for (let moved = true; moved;) {
    moved = false;
    for (const [name, body] of bodies) {
      if (out.has(name)) continue;
      if (!new RegExp(`\\b(?:${[PREDICATE, ...out].join("|")})\\s*\\(`).test(body)) continue;
      out.add(name);
      moved = true;
    }
  }
  return out;
}

/** From `at` to the `;` closing the statement it opens, brackets balanced. */
function statement(code: string, at: number): string {
  let depth = 0;
  for (let i = at; i < code.length; i++) {
    const c = code[i];
    if (c === '"' || c === "'" || c === "`") { i = skipString(code, i); continue; }
    if (c === "(" || c === "[" || c === "{") depth++;
    else if (c === ")" || c === "]" || c === "}") depth--;
    else if (c === ";" && depth <= 0) return code.slice(at, i);
  }
  return code.slice(at);
}

/**
 * Everywhere a file gives `name` a value: a `const`, and the setter of the
 * `useState` it is held in.
 *
 * The setter half is not optional. Weak spots and due are snapshotted into
 * state when their button is pressed, so the binding the overlay is dealt is
 * never the binding the queue filled, and a walk that only followed `const`
 * would decide a deck the queue built came from nowhere.
 */
function definitions(code: string, name: string): string[] {
  const out: string[] = [];
  for (const m of code.matchAll(new RegExp(`\\bconst\\s+${name}\\b[^=;{}]*=`, "g"))) {
    out.push(statement(code, m.index + m[0].length));
  }
  const setter = `set${name[0].toUpperCase()}${name.slice(1)}`;
  for (const m of code.matchAll(new RegExp(`\\b${setter}\\s*\\(`, "g"))) {
    const open = code.indexOf("(", m.index);
    out.push(code.slice(open + 1, closeParen(code, open) - 1));
  }
  return out;
}

/**
 * Is the thing at `at` drawn only if something asked the predicate?
 *
 * `guardsAt` gives the conditions that decide whether a position is drawn at
 * all — not the whole component, just what stands between it and the page. A
 * component may hold the answer in a `const` and never consult it, which is
 * why the mention has to be found here and the binding named in a guard is
 * followed one hop back to whatever gave it its value.
 */
function askedBefore(code: string, body: string, at: number): boolean {
  const asks = new RegExp(`\\b${PREDICATE}\\s*\\(`);
  for (const head of guardsAt(code, at)) {
    if (asks.test(head)) return true;
    for (const m of head.matchAll(/[A-Za-z_$][\w$]*/g)) {
      if (definitions(body, m[0]).some((d) => asks.test(d))) return true;
    }
  }
  return false;
}

/**
 * Which offsets sit inside a string.
 *
 * The i18n key for the readback is `pack.lastRated`, so the name of the
 * binding holding the rating occurs inside the sentence drawing it. Counted as
 * a mention of the binding it is a claim the guard has to cover, which is true
 * here by luck and would not be for the next key that happens to spell one.
 */
function stringMask(code: string): boolean[] {
  const mask = new Array<boolean>(code.length).fill(false);
  for (let i = 0; i < code.length; i++) {
    const c = code[i];
    if (c !== '"' && c !== "'" && c !== "`") continue;
    const end = Math.min(skipString(code, i), code.length - 1);
    for (let k = i; k <= end; k++) mask[k] = true;
    i = end;
  }
  return mask;
}

/** The bindings in a body that hold a rating this screen has already stored. */
function ratingReads(body: string): string[] {
  const out: string[] = [];
  for (const m of body.matchAll(/\bconst\s+([A-Za-z_$][\w$]*)\s*=/g)) {
    if (/\.ease\b/.test(statement(body, m.index + m[0].length))) out.push(m[1]);
  }
  return out;
}

/**
 * The other places a component states something about the rating of the card
 * in front of it: the stored rating drawn back to the student, and the
 * sentence inviting a press.
 *
 * Both are found by shape rather than by name. A stored rating is whatever was
 * read out of an `.ease`, wherever it is drawn rather than merely tested — a
 * binding in a guard head is the screen asking about it, not saying it. The
 * invitation is any translated sentence whose key ends in a segment that opens
 * with `rate`, which is what this dictionary calls a sentence telling the
 * student to rate; a second one added under a new screen is in this sweep
 * without anyone editing a list.
 */
function ratingClaims(body: string): number[] {
  const out: number[] = [];
  const quoted = stringMask(body);
  for (const name of ratingReads(body)) {
    for (const m of body.matchAll(new RegExp(`\\b${name}\\b`, "g"))) {
      if (quoted[m.index]) continue;
      if (/\bconst\s+$/.test(body.slice(Math.max(0, m.index - 12), m.index))) continue;
      if (/^\s*(?:&&|\|\||\?|\))/.test(body.slice(m.index + name.length))) continue;
      out.push(m.index);
    }
  }
  for (const m of body.matchAll(/\bt\(\s*"([^"]*)"/g)) {
    if (/^rate/i.test(m[1].split(".").pop() ?? "")) out.push(m.index);
  }
  return out;
}

/** Does anything `seed` is built from come out of a vouched queue function? */
function fromTheQueue(code: string, seed: string, vouched: Set<string>): boolean {
  const seen = new Set<string>();
  let frontier = [seed];
  for (let hop = 0; hop < 6 && frontier.length > 0; hop++) {
    const next: string[] = [];
    for (const text of frontier) {
      for (const m of text.matchAll(/[A-Za-z_$][\w$]*/g)) {
        if (vouched.has(m[0])) return true;
        if (seen.has(m[0])) continue;
        seen.add(m[0]);
        next.push(...definitions(code, m[0]));
      }
    }
    frontier = next;
  }
  return false;
}

/**
 * The prop values on an opening tag that could be the cards, which is every
 * one that isn't a handler.
 *
 * `onRate` is where the rating goes, not where the deck comes from, and its
 * body reaches half the screen. Following it would let any element be vouched
 * for by whatever its rating writer happens to mention.
 */
function dataProps(element: string): string {
  let out = "";
  for (const m of element.matchAll(/\b([A-Za-z_$][\w$]*)=\{/g)) {
    if (/^on[A-Z]/.test(m[1])) continue;
    const open = element.indexOf("{", m.index);
    out += `${element.slice(open + 1, blockEnd(element, open) - 1)}\n`;
  }
  return out;
}

/** Every place in the tree that renders `<Name`, with the cards it is dealt. */
function renderSites(name: string, tree = TREE): { rel: string; code: string; seed: string }[] {
  const out: { rel: string; code: string; seed: string }[] = [];
  for (const [rel, code] of tree) {
    for (const m of code.matchAll(new RegExp(`<${name}\\b`, "g"))) {
      out.push({ rel, code, seed: dataProps(tag(code, m.index)) });
    }
  }
  return out;
}

/**
 * What is wrong with the rating control at `at`, or null.
 *
 * A pure predicate with its own counterexamples below, because a rule that only
 * ever meets the tree it was written against can be weakened without anything
 * noticing.
 */
function controlFault(rel: string, code: string, at: number, vouched: Set<string>, tree = TREE): string | null {
  const drawn = owner(code, at);
  if (!drawn) return `${rel} draws a rating control outside any component`;
  if (askedBefore(code, drawn.body, at)) {
    // It asked and listened. Then it answers for everything else it says about
    // this card's rating: two claims drawn from one question, disagreeing,
    // is the shape of the defect this file is here about.
    for (const claim of ratingClaims(drawn.body)) {
      if (askedBefore(code, drawn.body, drawn.from + claim)) continue;
      const said = drawn.body.slice(claim, claim + 48).split("\n")[0];
      return `${rel}: <${drawn.name}> hides its rating controls from a card ${PREDICATE} rejects and then draws \`${said}\` for it anyway`;
    }
    return null;
  }
  const sites = renderSites(drawn.name, tree);
  if (sites.length === 0) {
    return `${rel}: <${drawn.name}> draws a rating control no ${PREDICATE} answer stands in front of, and nothing renders it`;
  }
  for (const site of sites) {
    if (fromTheQueue(site.code, site.seed, vouched)) continue;
    return `${rel}: <${drawn.name}> draws a rating control no ${PREDICATE} answer stands in front of, and ${site.rel} deals it cards from outside ${QUEUE_MODULE}`;
  }
  return null;
}

/** Every rating control in the tree, as [file, source, position]. */
function controls(tree = TREE): [string, string, number][] {
  const out: [string, string, number][] = [];
  for (const [rel, code] of tree) for (const at of ratingControls(code)) out.push([rel, code, at]);
  return out;
}

const VOUCHED = vouchedNames();

test("the queue's own call graph says which lists have applied the rule", () => {
  // The set this file leans on. Both halves matter: a walk that returns
  // everything vouches for a deck built by anything, and one that returns
  // nothing makes every control fall back to asking the predicate itself —
  // which would pass today and fail the next honest screen.
  assert.ok(VOUCHED.has(PREDICATE) === false, `${PREDICATE} is the rule, not a list built with it`);
  for (const list of ["studyableCards", "buildReviewQueue"]) {
    assert.ok(VOUCHED.has(list), `${list} applies the blank-side rule and the walk missed it`);
  }
  for (const other of ["isDue", "oneRowPerCard", "flattenCards"]) {
    assert.ok(!VOUCHED.has(other), `${other} decides nothing about blank sides — vouching for it is vacuous`);
  }
  // Reached through another function rather than by naming the predicate, so
  // this is the transitive step working.
  assert.ok(VOUCHED.has("ratedCards"), "a list built on a vouched list is vouched too");
});

test("the scan can tell a rating control from a button with a word on it", () => {
  const yes = [
    `<button onClick={() => rate("hard")} aria-keyshortcuts="1">Hard</button>`,
    `<button onClick={() => { onRate(index, "easy"); setFlipped(false); }}>Easy</button>`,
    `<button\n  type="button"\n  onClick={() => handleRate("medium")}\n>Medium</button>`,
  ];
  for (const source of yes) {
    assert.equal(ratingControls(source).length, 1, `missed a rating control: ${source}`);
  }
  const no = [
    `<button onClick={reset}>hard</button>`,
    `<button aria-label="hard" onClick={reset} />`,
    `<button onClick={() => setTone("hard-mode")}>Go</button>`,
    // Not a control at all — a read of the journal, in the same file as one.
    `const hardCardPairs = pairsOf(ratedCards(packRow, cardProgress, "hard"));`,
  ];
  for (const source of no) {
    assert.equal(ratingControls(source).length, 0, `read a rating control into: ${source}`);
  }
});

test("the walk that says where a deck came from can say no", () => {
  const dealt = (binding: string) => {
    const code = `function Screen() {\n  ${binding}\n  return <Deal flashcards={deck.map((p) => p.card)} onRate={rateCard} />;\n}`;
    return fromTheQueue(code, dataProps(tag(code, code.indexOf("<Deal"))), VOUCHED);
  };
  assert.ok(dealt("const deck = pairsOf(studyableCards(packRow));"), "a deck the queue built read as one it didn't");
  assert.ok(
    dealt("const [deck, setDeck] = useState([]);\n  const snap = pairsOf(dueCards(packRow, cardProgress, today));\n  const press = () => setDeck([...snap]);"),
    "a deck snapshotted into state on a press is still a deck the queue built",
  );
  assert.ok(!dealt("const deck = flashcards.map((card, idx) => ({ card, idx }));"),
    "pairing the stored array up by hand skips nothing — it only looks like the safe shape");
  assert.ok(!dealt("const deck = flashcards.filter((c) => c.question);"),
    "half the rule is not the rule: a card with a question and no answer is still unaskable");
  // The handler is not the deck. Without this, any element is vouched for by
  // whatever its rating writer happens to mention.
  const viaHandler = `function Screen() {\n  const deck = flashcards;\n  const rateCard = (i, e) => log(dueCards(packRow, cardProgress, today), i, e);\n  return <Deal flashcards={deck} onRate={rateCard} />;\n}`;
  assert.ok(!fromTheQueue(viaHandler, dataProps(tag(viaHandler, viaHandler.indexOf("<Deal"))), VOUCHED));
});

test("the rule can tell a guarded rating control from an unguarded one", () => {
  const grid = (guard: string) => `function Card({ question, answer, onRate, index }: Props) {
  const ratable = ${guard};
  return (<div>
    {flipped && ratable && (<button onClick={() => onRate(index, "hard")}>Hard</button>)}
  </div>);
}
function Screen() {
  return (<div>{flashcards.map((card, i) => <Card key={i} question={card.question} answer={card.answer} index={i} onRate={rateCard} />)}</div>);
}`;
  const tree = (source: string): [string, string][] => [["app/fake/page.tsx", source]];
  const faultIn = (source: string) => {
    const [rel, code] = tree(source)[0];
    return controlFault(rel, code, ratingControls(code)[0], VOUCHED, tree(source));
  };
  assert.equal(faultIn(grid(`${PREDICATE}({ question, answer })`)), null);
  assert.match(
    faultIn(grid("!!question && !!answer")) ?? "",
    /deals it cards from outside/,
    "a hand-rolled copy of the rule is the thing that drifts — this is what the predicate is for",
  );
  assert.match(
    faultIn(grid("flipped")) ?? "",
    /deals it cards from outside/,
    "a control drawn straight from the stored deck is what this whole file is about",
  );
  // A component nobody renders cannot be vouched for by its call sites.
  const orphan = `function Card({ onRate, index }: Props) {
  return <button onClick={() => onRate(index, "easy")}>Easy</button>;
}`;
  assert.match(faultIn(orphan) ?? "", /nothing renders it/);

  // Asked and not listened to. The answer is computed, sits in a `const`, and
  // the buttons are drawn regardless — which is the original defect with a
  // spare variable next to it, and reads on screen exactly like never asking.
  const unheard = `function Card({ question, answer, onRate, index }: Props) {
  const ratable = ${PREDICATE}({ question, answer });
  return (<div>
    {flipped && (<button onClick={() => onRate(index, "hard")}>Hard</button>)}
  </div>);
}
function Screen() {
  return (<div>{flashcards.map((card, i) => <Card key={i} question={card.question} answer={card.answer} index={i} onRate={rateCard} />)}</div>);
}`;
  assert.match(
    faultIn(unheard) ?? "",
    /deals it cards from outside/,
    "a component that holds the answer without consulting it has not asked",
  );
});

test("a screen that hides the buttons cannot keep the rest of the claim", () => {
  const tree = (source: string): [string, string][] => [["app/fake/page.tsx", source]];
  const faultIn = (source: string) => {
    const [rel, code] = tree(source)[0];
    return controlFault(rel, code, ratingControls(code)[0], VOUCHED, tree(source));
  };
  const card = (readback: string, invitation: string) => `function Card({ question, answer, onRate, index, progress }: Props) {
  const ratable = ${PREDICATE}({ question, answer });
  const lastRated = progress?.ease ? EASE_STYLE[progress.ease] : null;
  return (<div>
    ${invitation}
    {flipped && ratable && (<button onClick={() => onRate(index, "hard")}>Hard</button>)}
    ${readback}
  </div>);
}
function Screen() {
  return (<div>{flashcards.map((card, i) => <Card key={i} question={card.question} answer={card.answer} index={i} onRate={rateCard} progress={p} />)}</div>);
}`;
  const honest = `{lastRated && ratable && (<p>{t(lastRated.key)}</p>)}`;
  const prompt = `{ratable && <span>{t("pack.rateHowWell")}</span>}`;
  assert.equal(faultIn(card(honest, prompt)), null);
  assert.match(
    faultIn(card(`{lastRated && (<p>{t(lastRated.key)}</p>)}`, prompt)) ?? "",
    /draws `[^`]*lastRated/,
    "the rating printed back is the same claim the buttons make — a screen holding both answers is the defect",
  );
  assert.match(
    faultIn(card(honest, `<span>{t("pack.rateHowWell")}</span>`)) ?? "",
    /draws `t\("pack\.rateHowWell"/,
    "an invitation to rate over a card that cannot be rated points at nothing",
  );
});

test("the scan can tell a rating a screen states from one it asks about", () => {
  const body = `{
  const lastRated = progress?.ease ? EASE_STYLE[progress.ease] : null;
  const nudge = t("pack.clickToReveal");
  const count = rows.length;
  return (<div>{lastRated && <p style={{ color: lastRated.color }}>{t("pack.lastRated")}</p>}</div>);
}`;
  assert.deepEqual(ratingReads(body), ["lastRated"], "a binding read out of an `.ease` is the stored rating");
  const claims = ratingClaims(body).map((at) => body.slice(at, at + 15));
  // Four mentions of `lastRated`: the declaration, the guard that asks about
  // it, the colour it draws, and the i18n key that happens to spell its name.
  // Only the colour is the screen saying something about this card's rating.
  assert.deepEqual(claims, ["lastRated.color"], `read too much or too little as a claim: ${claims}`);
  assert.equal(ratingClaims(`{ const x = t("pack.rateHowWell"); }`).length, 1, "the invitation to rate is a claim");
  assert.equal(ratingClaims(`{ const x = t("pack.clickToReveal"); const y = t("study.accuracy"); }`).length, 0);
});

test("the sweep is actually finding the app's rating controls", () => {
  const found = controls();
  // A walker that finds nothing passes the rule below forever. These are the
  // counts that would have to collapse for that to go unnoticed.
  assert.ok(found.length >= 3, `only found ${found.length} rating controls in the whole tree`);
  const files = new Set(found.map(([rel]) => rel));
  assert.ok(files.size >= 2, `every rating control the sweep can see is in one file: ${[...files]}`);
  for (const [rel, code, at] of found) {
    assert.ok(owner(code, at), `${rel} has a rating control this file can't attribute to a component`);
  }
});

test("every rating control in the app is drawn for a card the schedule would accept", () => {
  const faults = controls()
    .map(([rel, code, at]) => controlFault(rel, code, at, VOUCHED))
    .filter((f): f is string => f !== null);
  assert.deepEqual(faults, [], "a rating this cannot count is a rating the student will never see again");
});

test("at least one control is carried by the predicate and nothing else", () => {
  // The other half of the sweep above. Every control in the tree could satisfy
  // the rule through its call sites, and then dropping `isStudyable` from a
  // component would break nothing here — so this pins that the branch which
  // reads the card in front of it is load-bearing on a real screen.
  const carried = controls().filter(([, code, at]) => {
    const drawn = owner(code, at);
    if (!drawn || !askedBefore(code, drawn.body, at)) return false;
    return renderSites(drawn.name).some((site) => !fromTheQueue(site.code, site.seed, VOUCHED));
  });
  assert.ok(
    carried.length > 0,
    `no rating control in the tree is dealt a card straight from a stored deck and checked on the spot — if that is really true, ${PREDICATE} has stopped being what holds one up`,
  );
});
