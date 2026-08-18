/**
 * Who is allowed to tell a student their connection is the problem.
 *
 * "Check your connection and try again" is a claim about the reader's own
 * network — their router, their train tunnel, their café wifi. It is only ever
 * knowable from one thing: nothing came back. The moment an answer arrives, of
 * any shape, the connection has just been demonstrated to work, and the
 * sentence is a screen stating what it does not know — and worse, sending the
 * student off to fix something that isn't broken while the thing that is stays
 * broken.
 *
 * /feedback said it for every failure it could have. A row-level-security
 * policy refusing the insert, a column constraint, a 500 out of PostgREST, a
 * captive portal answering 200 with its own HTML: all of them arrived as a
 * completed round trip, and all of them told the student to check their
 * connection. This is the app's one support channel, so the person reading it
 * is usually there because something else already went wrong.
 *
 * The rule this file holds, and the reason it is a rule rather than a list:
 *
 *   A sentence that blames the reader's network may be raised only from
 *   evidence that no answer arrived. Every answered request — whatever its
 *   status, whatever its body, whether or not it carried an error code — must
 *   produce a sentence that claims nothing about their network.
 *
 * Both halves of that are measured rather than assumed. Which sentences blame
 * the network is read out of the English dictionary, not hardcoded here, so
 * rewording a string into a network claim fails this file. And what a failed
 * insert actually looks like is measured with a real supabase-js client over an
 * injected transport, because the premise the page rests on is a fact about the
 * library: a fetch that never resolves does NOT throw — it comes back through
 * `error` with `status` 0 — which is why the catch block is not the offline
 * branch and `status` is the only witness there is.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import ts from "typescript";
import { createClient } from "@supabase/supabase-js";

import { LOCALES } from "../lib/i18n/config";
import { loadDictionary, translate } from "../lib/i18n";
import { src, blockEnd, closeParen } from "./source-scan";
import { withoutComments } from "./strip-comments";

const PAGE = "app/feedback/page.tsx";
const code = withoutComments(src(PAGE));

// ── The page's own decision, lifted out and run for real ───────────────────

/** The source text of a top-level `function name(…) {…}` in the page. */
function declaration(name: string): string {
  const start = code.indexOf(`function ${name}(`);
  assert.notEqual(start, -1, `${PAGE} no longer declares ${name}`);
  const open = code.indexOf("{", closeParen(code, code.indexOf("(", start)));
  return code.slice(start, blockEnd(code, open));
}

/** The `const NAME = …;` line for a top-level constant in the page. */
function constant(name: string): string {
  const start = code.indexOf(`const ${name} =`);
  assert.notEqual(start, -1, `${PAGE} no longer declares ${name}`);
  return code.slice(start, code.indexOf("\n", start));
}

/**
 * The page's failureKey, compiled and callable.
 *
 * Compiled with the real TypeScript transpiler rather than a hand-rolled strip
 * of the annotations: the point of this file is that it runs the page's own
 * decision, and a regex that quietly mangles it would be testing something
 * else. A failure to extract throws here rather than passing by not looking.
 */
function pageDecision(): (status: number, code?: string) => string {
  const source = `${constant("MISSING_TABLE")}\n${declaration("failureKey")}\nexports.fn = failureKey;`;
  const js = ts.transpileModule(source, {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 },
  }).outputText;
  const exported: Record<string, unknown> = {};
  new Function("exports", "module", js)(exported, { exports: exported });
  const fn = exported.fn;
  assert.equal(typeof fn, "function", "failureKey didn't come out of the page as a function");
  return fn as (status: number, code?: string) => string;
}

/** The codes the page treats as "that table isn't there", read from the page. */
function missingTableCodes(): string[] {
  const line = constant("MISSING_TABLE");
  const inner = line.slice(line.indexOf("[") + 1, line.lastIndexOf("]"));
  const codes = JSON.parse(`[${inner}]`) as string[];
  assert.ok(codes.length > 0, "MISSING_TABLE is empty");
  return codes;
}

// ── Which sentences blame the reader, read out of the dictionary ───────────

let dictionaries: Promise<unknown> | null = null;
function ready(): Promise<unknown> {
  dictionaries ??= Promise.all(LOCALES.map((l) => loadDictionary(l)));
  return dictionaries;
}

/**
 * Does this key's English put the fault on the reader's own network?
 *
 * Derived from the string, not from a list of keys, so a sentence reworded into
 * a network claim is caught wherever it is used.
 */
function blamesTheNetwork(key: string): boolean {
  return /\b(connection|offline)\b/i.test(translate("en", key));
}

// ── What a failed insert actually looks like ───────────────────────────────

type Reply = (input: RequestInfo | URL, init?: RequestInit) => Promise<Response>;

function client(reply: Reply) {
  return createClient("https://probe.supabase.co", "probe-anon-key", {
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
    global: { fetch: reply as unknown as typeof fetch },
  });
}

/** Statuses a request to PostgREST can come back with, ours or the edge's. */
const ANSWERED = [200, 201, 400, 401, 403, 404, 409, 413, 422, 429, 500, 502, 503, 504];

/** Codes a body can name, including the two the page has a sentence for. */
const CODES = [...["PGRST205", "42P01"], "42501", "PGRST301", "23505", "22001", "PGRST116"];

type Body = { name: string; make: (code: string) => BodyInit | null; type?: string };

/** The body shapes a failure arrives in — only the first is PostgREST's own. */
const BODIES: Body[] = [
  { name: "postgrest json", make: (c) => JSON.stringify({ code: c, message: "no", details: null, hint: null }), type: "application/json" },
  { name: "json without a code", make: () => JSON.stringify({ message: "no", details: null, hint: null }), type: "application/json" },
  { name: "an html error page", make: () => "<html><body>Gateway</body></html>", type: "text/html" },
  { name: "nothing at all", make: () => null },
];

/** Transports where the request never gets an answer. */
const BLIND: Array<[string, unknown]> = [
  ["a rejected fetch", new TypeError("Failed to fetch")],
  ["a plain network error", new Error("fetch failed")],
  ["an aborted request", Object.assign(new Error("aborted"), { name: "AbortError" })],
  ["a rejection that isn't an Error", "boom"],
];

type Case = { what: string; status: number; code?: string; carried?: string };

let corpus: Promise<Case[]> | null = null;

async function cases(): Promise<Case[]> {
  corpus ??= (async () => {
    const out: Case[] = [];

    for (const [what, thrown] of BLIND) {
      const sb = client(async () => { throw thrown; });
      const { error, status } = await sb.from("feedback").insert({ message: "hi" });
      assert.ok(error, `${what} produced no error at all`);
      out.push({ what, status, code: error.code });
    }

    for (const status of ANSWERED) {
      for (const body of BODIES) {
        for (const carried of body.name === "postgrest json" ? CODES : [""]) {
          const sb = client(async () => new Response(body.make(carried), {
            status,
            headers: body.type ? { "content-type": body.type } : undefined,
          }));
          const answer = await sb.from("feedback").insert({ message: "hi" });
          if (!answer.error) continue;
          out.push({
            what: `${status} with ${body.name}${carried ? ` (${carried})` : ""}`,
            status: answer.status,
            code: answer.error.code,
            carried: carried || undefined,
          });
        }
      }
    }

    return out;
  })();
  return corpus;
}

// ── The premise ────────────────────────────────────────────────────────────

test("a fetch that never resolves is reported, not thrown — and it is the only thing without a status", async () => {
  // The whole fix rests on this. If supabase-js threw on a dead connection the
  // catch block would be the offline branch and `status` would be pointless; it
  // does not, so the catch is a throw from somewhere unnamed and `status` is
  // the only witness to whether anything came back.
  const all = await cases();
  const blind = all.filter((c) => BLIND.some(([what]) => what === c.what));
  assert.equal(blind.length, BLIND.length, "a transport failure went missing");
  for (const c of blind) {
    assert.equal(c.status, 0, `${c.what} came back with a status`);
    assert.ok(!c.code, `${c.what} came back with a code (${c.code})`);
  }
  for (const c of all.filter((c) => !blind.includes(c))) {
    assert.notEqual(c.status, 0, `${c.what} was measured as having no answer`);
  }
});

test("the corpus covers both sides, and bodies with no code at all", async () => {
  // A rule tested only against evidence of one kind is a rule that passed by
  // never being asked.
  const all = await cases();
  assert.ok(all.filter((c) => c.status === 0).length >= 4, "no blind failures were measured");
  assert.ok(all.filter((c) => c.status !== 0).length >= 30, "too few answered failures were measured");
  assert.ok(all.some((c) => c.status !== 0 && !c.code), "no answered failure arrived without a code");
  assert.ok(all.some((c) => c.status === 200), "a proxy answering 200 with its own body was never measured");
  for (const wanted of missingTableCodes()) {
    assert.ok(all.some((c) => c.code === wanted), `${wanted} never reached the page`);
  }
});

// ── The rule ───────────────────────────────────────────────────────────────

test("the network is blamed only where nothing came back", async () => {
  await ready();
  const failureKey = pageDecision();
  for (const c of await cases()) {
    const key = failureKey(c.status, c.code);
    assert.equal(
      blamesTheNetwork(key),
      c.status === 0,
      `${c.what} → ${key} ("${translate("en", key)}")`,
    );
  }
});

test("the server being unset up is claimed only where the server said so", async () => {
  // The other direction of the same rule: a sentence about our own deployment
  // is knowable only from the server naming it. Without this, "no code at all"
  // could be swept into the same branch and every unrecognised failure would
  // report a table we can see is there.
  await ready();
  const failureKey = pageDecision();
  const missing = new Set(missingTableCodes());
  for (const c of await cases()) {
    const key = failureKey(c.status, c.code);
    assert.equal(
      key === "feedback.notSetUp",
      Boolean(c.code && missing.has(c.code)),
      `${c.what} → ${key}`,
    );
  }
});

test("every sentence the page can reach exists in all nine other languages", async () => {
  await ready();
  const failureKey = pageDecision();
  const keys = new Set((await cases()).map((c) => failureKey(c.status, c.code)));
  assert.ok(keys.size >= 3, "the page has stopped telling the failures apart");
  for (const key of keys) {
    for (const locale of LOCALES) {
      const out = translate(locale, key);
      assert.notEqual(out, key, `${locale} renders the key path for ${key}`);
      assert.ok(out.trim().length > 0, `${locale} ${key} is blank`);
    }
  }
});

test("no language quietly reuses the connection sentence for an answered failure", async () => {
  // blamesTheNetwork reads English. A translation that put "check your
  // connection" into the generic failure would restore the defect in nine
  // locales while this file watched the tenth.
  await ready();
  const failureKey = pageDecision();
  const blind = failureKey(0, undefined);
  const answered = new Set((await cases()).filter((c) => c.status !== 0).map((c) => failureKey(c.status, c.code)));
  assert.ok(!answered.has(blind), "an answered failure reuses the blind sentence");
  for (const key of answered) {
    for (const locale of LOCALES) {
      assert.notEqual(translate(locale, key), translate(locale, blind), `${locale} ${key} is the blind sentence`);
    }
  }
});

// ── The evidence reaches the decision ──────────────────────────────────────

test("the page hands the decision what actually came back", async () => {
  // The rule above is worth nothing if the screen decides on something else.
  assert.match(
    code,
    /const \{ error: insertError, status \} = await supabase\.from\("feedback"\)\.insert\(/,
    "the insert's status is thrown away at the destructure",
  );
  assert.match(
    code,
    /setError\(t\(failureKey\(status, insertError\.code\)\)\)/,
    "the failure sentence isn't chosen from the status and the code",
  );
});

test("no sentence on the page blames the network without going through that decision", async () => {
  await ready();
  for (let at = code.indexOf("setError("); at !== -1; at = code.indexOf("setError(", at + 1)) {
    const call = code.slice(at, closeParen(code, code.indexOf("(", at)));
    for (const [, key] of call.matchAll(/"([a-z][A-Za-z]*\.[A-Za-z]+)"/g)) {
      assert.ok(
        !blamesTheNetwork(key),
        `${call.trim()} names ${key} ("${translate("en", key)}") without asking what came back`,
      );
    }
  }
});
