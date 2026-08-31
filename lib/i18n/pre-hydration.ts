import { DEFAULT_LOCALE, FIXED_LANGUAGE_PATHS, LANG_PARAM, LOCALES, STORAGE_KEY } from "./config";

/**
 * The script that decides the page's language before React hydrates.
 *
 * It has to run here, in the head, rather than in the provider: the font stack
 * is chosen by CSS on `html[data-lang]`, so a language settled after hydration
 * means the first paint is drawn in the wrong script. Chinese is the sharp
 * case — the default stack lists the Japanese fonts first, and only the
 * `data-lang="zh"` rule flips that, so without this a Chinese reader sees
 * Japanese glyph forms for shared Han characters before the page settles.
 *
 * Kept in its own module rather than inline in app/layout.tsx so it can be run
 * against a stub and checked against the provider that has to agree with it.
 * The two deciding the same thing differently is precisely a page that paints
 * in one language and hydrates into another; see tests/lang-link.test.ts.
 *
 * Written in ES5 by hand: this ships as source into every HTML response and
 * nothing transpiles or minifies it.
 */
export function preHydrationLanguageScript(): string {
  const L = JSON.stringify(LOCALES);
  const K = JSON.stringify(STORAGE_KEY);
  const D = JSON.stringify(DEFAULT_LOCALE);
  const P = JSON.stringify(LANG_PARAM);
  const E = JSON.stringify(FIXED_LANGUAGE_PATHS);
  return [
    "try{",
    `var L=${L},K=${K},g=null;`,
    // A link that names a language wins over everything: it's an explicit
    // choice made for this visit, and the whole point is to reach someone
    // whose stored and detected languages are both the wrong answer.
    "try{",
    `var q=new URLSearchParams(location.search).get(${P});`,
    'if(q){q=q.trim().toLowerCase().split("-")[0].split("_")[0];if(L.indexOf(q)>=0)g=q;}',
    "}catch(e){}",
    // Persisted, or the language would be lost on the first click off the
    // landing page — which is the click that matters.
    "if(g){try{localStorage.setItem(K,g);}catch(e){}}",
    "else{",
    // Its own try: a storage read throws in some privacy modes, and when that
    // took the whole script with it the two attributes below never got set at
    // all. A Sinhala reader in a private window got the fallback font for
    // their entire first paint, for no reason but a blocked read.
    "try{g=localStorage.getItem(K);}catch(e){}",
    "if(L.indexOf(g)<0){",
    // Prefix matching, mirroring detectLocale() in ./config. No locale code is
    // a prefix of another, so the order of the list doesn't matter.
    `var n=(navigator.language||"").toLowerCase();g=${D};`,
    "for(var i=0;i<L.length;i++){if(n.indexOf(L[i])===0){g=L[i];break;}}",
    "}",
    "}",
    // The two attributes say different things, so on the fixed-language routes
    // they differ.  `data-lang` is the reader's language and picks the font
    // stack.  `lang` is the language of the words: on a page that is English in
    // every locale it has to say English, or a screen reader reads English
    // aloud through a Spanish voice — and on `/es` it has to say Spanish for
    // the same reason pointed the other way.  A lookup rather than a membership
    // test, because the answer is now the language rather than merely "yes".
    // Mirrors pageLanguage() in ./config — see the note there.
    `var E=${E},p=location.pathname;`,
    'if(p.length>1)p=p.replace(/\\/+$/,"");',
    // `||` rather than a `hasOwnProperty` guard: every key is a path, so it
    // starts with a slash, and nothing on Object.prototype does.
    "var w=E[p]||g;",
    'document.documentElement.setAttribute("lang",w);',
    'document.documentElement.setAttribute("data-lang",g);',
    "}catch(e){}",
  ].join("");
}
