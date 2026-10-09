"use client";

import { createContext, useContext, useEffect, useRef, useState, useCallback, useSyncExternalStore } from "react";
import { usePathname } from "next/navigation";
import { loadSupabase } from "@/lib/supabase-lazy";
import { sharedGetUser } from "@/lib/shared-user";
import { readProfile, saveProfile } from "@/lib/profile";
import { addressCarriesSignIn, authHint } from "@/lib/auth-hint";
import {
  DEFAULT_LOCALE,
  LOCALE_NAMES,
  STORAGE_KEY,
  adoptLocale,
  detectLocale,
  dictionaryFailed,
  dictionaryFailures,
  subscribeDictionaryFailures,
  isLocale,
  localeFromSearch,
  pageLanguage,
  translate,
  urlWithoutLangParam,
  type Locale,
} from "@/lib/i18n";
import { languageForEmptyProfile } from "@/lib/i18n/account-language";
import { followLinkLanguage } from "@/lib/i18n/follow-link";
import { requestDictionaryEarly } from "@/lib/i18n/early-dictionary";

/**
 * The reader's dictionary, asked for as this module is evaluated.
 *
 * The mount effect below is where the language is decided, and it used to be
 * where the dictionary was first asked for: after the last first-wave script
 * and after hydration, which on a slow phone is five seconds into a cold open
 * for a 33 kB chunk the splash is waiting on. Asked for here it travels with
 * the first wave instead.
 *
 * Only the request moves. `loadDictionary` never rejects and keeps one
 * download per language, so the effect's `adoptLocale` joins this one, or
 * finds the words already in memory, or finds the failure recorded and draws
 * the same "Try again" line it drew before. No state is set, nothing is
 * stored, and the page still claims a language only from the effect.
 *
 * Which language, and why a reader nobody has named a language for is left
 * alone, is lib/i18n/early-dictionary.ts, and so is the raw loader: this file
 * settles what the page claims and goes through `adoptLocale` for that, which
 * tests/language-claimed-is-a-language-loaded.test.ts holds it to. Never on
 * the server: there is no
 * address to read and the dictionaries are ordinary modules there.
 */
if (typeof window !== "undefined") {
  try {
    requestDictionaryEarly(window.location.search, () => localStorage.getItem(STORAGE_KEY));
  } catch {}
}

type I18nCtx = {
  locale: Locale;
  /**
   * The language this reader asked for, which is not always the one on screen.
   *
   * `locale` is a claim about the words in memory, so it only moves once a
   * dictionary has arrived: a Sinhala reader whose chunk 404s is shown English
   * and `locale` says `en`, which is the truth about the page. It is not the
   * truth about the reader, and anything that writes a language down for later
   * — the link in a confirmation email, the metadata on a new account — has to
   * record this instead. /auth used `locale`, so one failed chunk on a slow
   * phone stamped `?lang=en` on the link (which then overwrote the stored `si`
   * on the device that opened it) and filed the account as English, the column
   * every reminder mail is written from.
   *
   * It is the `?lang=` on the address, else this device's stored choice, else
   * the browser's language; then whatever the menu or the account's own row
   * said afterwards. Known before the first dictionary is fetched, so a form
   * submitted in that window records the right one. `null` means nobody has
   * said: before the provider's effect has run, or in a browser that names no
   * language. A reader of it must send nothing then, never English.
   */
  wanted: Locale | null;
  setLocale: (l: Locale) => void;
  /** Translate a dot-path key, e.g. t("landing.hero.subtitle") */
  t: (key: string, vars?: Record<string, string | number>) => string;
  ready: boolean;
};

const LanguageContext = createContext<I18nCtx>({
  locale: DEFAULT_LOCALE,
  wanted: null,
  setLocale: () => {},
  t: (key) => key,
  ready: false,
});

/**
 * How `HtmlLanguage` tells the provider that the address now names a language.
 *
 * Its own context rather than a fifth field on the one above, for two reasons.
 * It is not part of what a page may do with the language — `setLocale` is the
 * reader choosing, and this is a link having been followed, which stores less
 * and saves nothing (see lib/i18n/follow-link.ts). And its value is one
 * callback that never changes, so nothing re-renders for it.
 */
const LinkLanguageContext = createContext<(asked: Locale) => void>(() => {});

/**
 * How `HtmlLanguage` tells the provider that a navigation happened, so that a
 * sign-in inside this document gets the account read its mount skipped. Its
 * own context for the reasons the one above has: one callback that never
 * changes, and not something a page may call.
 */
const SignInContext = createContext<() => void>(() => {});

/** Nothing has failed on the server, which fetches no chunks. */
const noFailures = () => 0;

export function LanguageProvider({ children }: { children: React.ReactNode }) {
  const [locale, setLocaleState] = useState<Locale>(DEFAULT_LOCALE);
  const [ready, setReady] = useState(false);
  // See `wanted` on the context's type.
  const [wanted, setWanted] = useState<Locale | null>(null);
  /**
   * Bumped by lib/i18n each time a dictionary is marked failed or arrives, so
   * the provider renders again when a download fails after mount — whichever
   * of the adopt sites below asked for it, and without any of them having to
   * remember to say so. What it renders is decided below from `wanted`.
   */
  const failures = useSyncExternalStore(subscribeDictionaryFailures, dictionaryFailures, noFailures);
  /**
   * The reader has opened the picker and chosen, so nothing below may choose
   * for them again.
   *
   * The profile sync in the effect below is three awaits deep — a dynamic
   * chunk, `auth.getUser()`, then `readProfile` — which is a second or more on
   * mobile data, and `ready` goes true before any of it so the picker is live
   * that whole time. The only door guarded was `?lang=`. So: a reader whose row
   * says `ko`, on a laptop with empty storage and an English browser, opens the
   * globe in that window and picks Spanish. The sync lands afterwards holding
   * the `chosen` it captured before the pick, sees `remote !== chosen`, and
   * turns the page Korean and rewrites storage to match — with `es` on its way
   * to the row, so the next load flips the other way.
   *
   * The quieter half is the branch above it: with `profiles.language` NULL,
   * which is the ordinary case since db/language-unset.sql, the sync writes
   * `chosen` — the language that was auto-detected and then rejected — and
   * because it is issued after the pick's own save it lands last. The screen
   * looks right and the account has recorded the wrong answer, which is what
   * the next device and the retention email in app/api/cron/reminders read.
   *
   * A ref, not state: nothing renders from it, and it has to be true for the
   * async continuations already in flight, which a re-render would not reach.
   */
  const picked = useRef(false);
  /**
   * The language the newest `?lang=` link asked for after the page was already
   * up — a press on a locale landing's button, which loads no document and so
   * runs neither the head script nor the mount effect below. Null until one is
   * followed.
   *
   * It stops the profile sync for the reason `asked` does at the top of it: a
   * reader who just followed `?lang=si` must not watch the page turn back a
   * second later, and the row must not be filled with the language they were
   * reading before the press. `asked` cannot say it, because it was read once,
   * at mount, and this press came after.
   */
  const followed = useRef<Locale | null>(null);
  /**
   * The account read the mount effect skipped because nobody was signed in,
   * kept to run once if somebody signs in without the document reloading.
   * Null when nothing is owed: the mount read the row, or had no business to
   * (a `?lang=` link, a pick), or the debt has been paid. See the effect.
   */
  const owedSync = useRef<(() => void) | null>(null);

  // Restore locale on mount: localStorage first, else auto-detect from the
  // browser language. Then sync from the user's saved profile preference if
  // they're signed in.
  //
  // Non-English dictionaries are code-split, so each switch awaits its chunk
  // before flipping state. That way the UI transitions once, straight from the
  // English first paint to the target language — never through a half-English
  // intermediate render.
  useEffect(() => {
    let cancelled = false;
    let chosen: Locale = DEFAULT_LOCALE;
    // What this device's own storage said, kept apart from `chosen`, which
    // folds it together with the browser's guess. The two are the same answer
    // on the first paint and different evidence afterwards: when the profile
    // turns out to be empty, a stored choice is this person's word and the
    // browser's language is only the phone's. See languageForEmptyProfile.
    let stored: Locale | null = null;
    // Whether `chosen` rests on anything. It starts as English because a page
    // has to be drawn in something, and that default is not a wish.
    let said = false;
    // A link that names a language wins over both. The order here has to match
    // the pre-hydration script in lib/i18n/pre-hydration.ts exactly: where they
    // disagree, the page paints in one language and hydrates into another.
    const asked = typeof window !== "undefined" ? localeFromSearch(window.location.search) : null;
    if (asked) {
      chosen = asked;
      said = true;
      // So the choice survives the first click off the landing page.
      try {
        localStorage.setItem(STORAGE_KEY, asked);
      } catch {}
    } else {
      try {
        const saved = localStorage.getItem(STORAGE_KEY);
        if (isLocale(saved)) {
          chosen = saved;
          stored = saved;
          said = true;
        } else if (typeof navigator !== "undefined") {
          chosen = detectLocale(navigator.language);
          said = true;
        }
      } catch {
        // localStorage blocked (incognito) — fall back to detection
        if (typeof navigator !== "undefined") {
          chosen = detectLocale(navigator.language);
          said = true;
        }
      }
    }
    // Read now, before the first await: the address is the evidence, and the
    // client that exchanges a provider's `?code=` or a recovery fragment strips
    // it from the URL on its way through. See the sync below.
    const finishingSignIn = addressCarriesSignIn();

    (async () => {
      // Before the first await, so it is true while the chunk is on its way
      // and stays true if the chunk never comes: `got` below is what loaded,
      // this is what was asked for. Inside the function rather than above it
      // only so the effect's own body sets no state.
      if (said) setWanted(chosen);
      // `adoptLocale` rather than `loadDictionary`, here and at both sites
      // below: a chunk that 404s resolves like one that arrived, so awaiting it
      // and then using `chosen` is a page announcing a language it does not
      // have the words for. What comes back is the language actually in
      // memory — see localeToClaim in lib/i18n.
      const got = await adoptLocale(chosen);
      if (cancelled) return;
      setLocaleState(got);
      setReady(true);

      // Cross-device preference: profiles.language wins if it differs — but
      // not over a link that named a language. Someone who just followed
      // `?lang=si` watching the page flip back a second later would read as
      // the app ignoring them, and the picker is still there if they disagree.
      if (asked || picked.current) return;
      if (followed.current) return;
      // Nobody to sync for. This provider is in the root layout, so every
      // visitor an ad sends in was downloading the auth SDK here — after the
      // page had rendered, but on the same phone and the same data plan — to
      // be told by `getUser()` that there is no account. lib/auth-hint answers
      // that from the keys supabase-js leaves in localStorage, with no network;
      // app/loading-wrapper.tsx and app/try/page.tsx make the same call. An
      // address finishing a sign-in still goes through, because its token is
      // not in storage yet and the sync is what that account is owed.
      //
      // Skipped, but owed. /auth signs in with a password and then moves on
      // with `router.push`, a client-side navigation inside this document, so
      // this effect never runs again: a Sinhala account on an English phone
      // read every screen after its sign-in in English, and generated its packs
      // in it, until something reloaded the page. `HtmlLanguage` hears every
      // navigation and calls `signedInSince` below, which runs this once the
      // first time storage holds a session — under the same guards as here,
      // asked again then, because a pick or a followed link in between is the
      // reader's word and outranks the row.
      if (authHint() === "out" && !finishingSignIn) {
        owedSync.current = () => {
          if (cancelled || picked.current || followed.current) return;
          // It catches its own failures; this is for one that escapes them.
          fromAccount().catch((e) => {
            console.error("[language] the account's language could not be read:", e);
          });
        };
        return;
      }
      await fromAccount();
    })();

    async function fromAccount() {
      try {
        // After the dictionary is applied, deliberately: this is a
        // cross-device refinement, and the page must not wait on an auth SDK
        // to render in the language localStorage already told us to use.
        //
        // `sharedGetUser`, not `getUser()`: on a hard load of /pack/<id> this
        // asks in the same second as the pack page and the tutor chrome, with
        // the same token, and was the one of the three still going to the auth
        // server on its own. See lib/shared-user.ts.
        const supabase = await loadSupabase();
        const { data: userData } = await sharedGetUser(supabase);
        if (!userData.user) return;
        const { row: profile, error: readError } = await readProfile<{ language?: string | null }>(
          supabase, userData.user.id, "language");
        // A read that failed is not an empty row. Taken as one, the branch
        // below wrote this device's guess over whatever the account had said —
        // a Sinhala student on an English phone, one slow read on mobile data,
        // and `profiles.language` said English from then on, which is the
        // column every reminder mail is written from. Nothing was learned, so
        // nothing changes: the language this device already chose stands, and
        // the next load asks again.
        if (readError) return;
        const remote = profile?.language;
        // Nothing stored, so there is nothing to be overridden by — tell the
        // row what this browser is reading instead, and stop.
        //
        // The column used to be `not null default 'en'`, which meant an account
        // that had never said anything claimed English in a voice
        // indistinguishable from a student who picked it, and this branch could
        // not exist. It outranked `chosen` two lines down, so a signed-in
        // Sinhala reader who had never opened a picker that was already showing
        // them Sinhala watched the page flip to English a second after every
        // load. db/language-unset.sql is what makes NULL sayable; this is what
        // then fills it in, and the retention email in
        // app/api/cron/reminders/route.ts is what reads it afterwards.
        //
        // What was asked for, not `got`: the same rule `setLocale` writes down below —
        // what the reader asked for is their preference whether or not its
        // dictionary chunk arrived, and storing the English we fell back to
        // would make the fallback permanent and cross-device.
        //
        // Except when this device knows nothing and the account does. The
        // signup wrote its language into user metadata (app/auth/page.tsx),
        // and the confirmation email is routinely opened somewhere else — the
        // Gmail app hands it to a browser with empty storage and an English
        // phone. `chosen` there is a guess about the phone, and writing it
        // down made the guess permanent: a Sinhala signup's next screen came
        // up English and so did every reminder after it. With no `?lang=` and
        // nothing stored here, the signup is the better evidence, so the page
        // turns to it and it is what gets written.
        if (!isLocale(remote)) {
          const answer = languageForEmptyProfile({
            asked,
            stored,
            signedUpIn: (userData.user.user_metadata as { language?: unknown } | undefined)?.language,
            reading: chosen,
          });
          if (answer !== chosen) {
            const gotRemote = await adoptLocale(answer);
            // Asked again on this side of the chunk, as the adopt below does.
            if (cancelled || picked.current || followed.current) return;
            setLocaleState(gotRemote);
            setWanted(answer);
            try {
              localStorage.setItem(STORAGE_KEY, answer);
            } catch {}
          }
          if (!cancelled && !picked.current && !followed.current) await saveProfile(supabase, userData.user.id, { language: answer });
          return;
        }
        if (remote !== chosen && !picked.current) {
          const gotRemote = await adoptLocale(remote);
          // Asked again after the await for the same reason `cancelled` is:
          // the chunk is a network round trip, and the pick can happen inside
          // it just as easily as before it.
          if (cancelled || picked.current || followed.current) return;
          setLocaleState(gotRemote);
          setWanted(remote);
          // The preference is stored whether or not its chunk arrived. What was
          // saved on another device is still what this reader asked for, and
          // the next load retries it; only the claim waits for the words.
          try {
            localStorage.setItem(STORAGE_KEY, remote);
          } catch {}
        }
      } catch {
        // not signed in / column missing — local preference stands
      }
    }

    return () => {
      cancelled = true;
      owedSync.current = null;
    };
  }, []);

  const setLocale = useCallback((l: Locale) => {
    // Before anything that can await: this is the flag the mount effect's
    // profile sync reads, and the whole point is that it is set by the time
    // that sync resumes. See `picked`.
    picked.current = true;
    // And what a link or a signup sent from this page records, from now: the
    // pick is the reader's word whether or not its dictionary arrives.
    setWanted(l);

    // Persist the choice straight away — it must survive even if the user
    // navigates away before the dictionary chunk finishes downloading.
    try {
      localStorage.setItem(STORAGE_KEY, l);
    } catch {}

    // And the link that brought them here has now been answered, so it has to
    // stop asking. `?lang=` beats storage on every load, including the reload
    // after this one — and the head script rewrites the stored value on its way
    // past, so leaving the parameter in place doesn't just ignore this pick, it
    // deletes it. Straight away, for the same reason as the line above: the
    // choice has to survive a navigation that happens before the chunk lands.
    //
    // The existing history entry is replaced rather than added to, and its
    // state is carried across rather than nulled — this is the same page, and
    // the router keeps its own bookkeeping in there.
    try {
      const answered = urlWithoutLangParam(window.location.href);
      if (answered) window.history.replaceState(window.history.state, "", answered);
    } catch {}

    (async () => {
      // Awaiting the chunk keeps the switch atomic: the whole page changes
      // language at once instead of tearing through a partially-English frame.
      // And when the chunk never arrives, nothing changes at all — the picker
      // falling back to English is the app saying so, which beats a page
      // labelled Sinhala with not one Sinhala word on it. The pick is already
      // stored above, so the next load tries again.
      setLocaleState(await adoptLocale(l));

      // Persist to the profile in the background (best-effort).
      //
      // saveProfile rather than a bare update: an UPDATE matching no rows is
      // not an error, so a user whose profile row didn't exist yet had their
      // language reset on every new device, with nothing reporting a failure.
      try {
        const supabase = await loadSupabase();
        const { data: userData } = await sharedGetUser(supabase);
        if (!userData.user) return;
        await saveProfile(supabase, userData.user.id, { language: l });
      } catch {}
    })();
  }, []);

  // A language named by the address after a client-side navigation. The order
  // of what happens, and everything it deliberately does not do — it is not a
  // pick, it saves nothing to the profile, it leaves `?lang=` in the URL — is
  // lib/i18n/follow-link.ts, where a test can run it.
  const followLink = useCallback((asked: Locale) => {
    void followLinkLanguage(asked, {
      picked: () => picked.current,
      claim: (l) => {
        followed.current = l;
      },
      latest: () => followed.current,
      store: (l) => {
        // A locale landing's signup button is such a link, and /auth is where
        // it leads: the language it names is the one the signup records.
        setWanted(l);
        try {
          localStorage.setItem(STORAGE_KEY, l);
        } catch {}
      },
      adopt: adoptLocale,
      show: setLocaleState,
    });
  }, []);

  // A navigation happened. If the mount skipped the account's language for a
  // visitor with no session and storage now holds one, this is a sign-in
  // inside this document, and the read is run now, once. Only `authHint()`
  // is asked — localStorage, no network — so a signed-out visitor moving
  // between pages still never loads the auth SDK.
  const signedInSince = useCallback(() => {
    const owed = owedSync.current;
    if (!owed || authHint() !== "in") return;
    owedSync.current = null;
    owed();
  }, []);

  const t = useCallback(
    (key: string, vars?: Record<string, string | number>) => translate(locale, key, vars),
    [locale],
  );

  // The reader asked for a language whose dictionary did not arrive, and the
  // page is showing English instead. Only then — nothing at all is rendered
  // for a reader whose words loaded, so their layout does not move.
  // `failures` is read so the line follows a failure that lands after mount.
  // English is never failed, nor is a language whose words are in memory.
  const lost = failures > 0 && wanted !== null && dictionaryFailed(wanted) ? wanted : null;

  return (
    <LanguageContext.Provider value={{ locale, wanted, setLocale, t, ready }}>
      <LinkLanguageContext.Provider value={followLink}>
        <SignInContext.Provider value={signedInSince}>
          <HtmlLanguage />
        </SignInContext.Provider>
      </LinkLanguageContext.Provider>
      {lost && <DictionaryFailed language={lost} t={t} />}
      {children}
    </LanguageContext.Provider>
  );
}

/**
 * One line saying the reader's language did not download, with the one thing
 * that fixes it.
 *
 * A failed dictionary chunk cannot be fetched again in the same document — the
 * bundler hands every later `import()` the same rejected promise — so the
 * picker, a navigation, waiting: none of it brings the words back. A reload
 * does. It is offered, never done on its own: a phone that is offline would
 * reload into the same failure, forever.
 *
 * The sentence is in English, because the reader's own words are what failed
 * to arrive, but it names their language in itself ("සිංහල"), which is the
 * part they will recognise. `role="status"`, not an alert: the page works, in
 * the wrong language, and nothing is interrupted to say so.
 */
function DictionaryFailed({ language, t }: { language: Locale; t: I18nCtx["t"] }) {
  const name = LOCALE_NAMES[language];
  const [before, after = ""] = t("common.languageLoadFailed", { language: "\u0000" }).split("\u0000");
  return (
    <div role="status" data-dictionary-failed={language}
      className="flex flex-wrap items-center justify-center gap-x-3 gap-y-1 px-4 py-2 text-sm"
      style={{ background: "var(--surface)", borderBottom: "1px solid var(--border)", color: "var(--text-secondary)" }}>
      <span className="min-w-0">
        {before}
        <span lang={language}>{name}</span>
        {after}
      </span>
      <button type="button" onClick={() => window.location.reload()}
        className="btn-ghost shrink-0 px-3 py-1 text-xs">
        {t("common.retry")}
      </button>
    </div>
  );
}

/**
 * Keeps the three language attributes true after hydration, and the language
 * itself true to the address after a navigation. Renders nothing.
 *
 * There are three because they are three different facts, and on seven routes
 * they do not agree:
 *
 *  - `<html lang>` is the language of the page's own words. On the routes in
 *    ENGLISH_ONLY_PATHS that is English however the reader has the app set.
 *  - `<body lang>` is the reader's language, inherited by every piece of chrome
 *    the app draws around the page — all of which is translated everywhere.
 *    app/loading-wrapper.tsx overrides it back on the element holding the page.
 *  - `data-lang` is the reader's language too, but it is not a language claim
 *    at all: globals.css selects the font stack off it. Every stack starts with
 *    the Latin face, so an English page is drawn identically under all nine.
 *
 * A component rather than a line inside the provider, because it needs
 * `usePathname()` and the provider does not: subscribing the provider to the
 * route would re-render every consumer of the context on every navigation, for
 * attributes nobody reads through React.
 *
 * The pathname matters because it decides `lang`, and a client-side navigation
 * runs no `<head>` script. Following a link from the homepage to /privacy used
 * to leave `lang` on whatever the last page said — which, for the seven routes
 * that are English in every locale, is the reader's language over English
 * words.
 *
 * Gated on `ready`: until the dictionary has loaded, `locale` is still the
 * DEFAULT_LOCALE placeholder, and writing that here would undo the answer the
 * pre-hydration script already worked out — a Sinhala reader's first paint in
 * the fallback font, which is the exact thing that script exists to prevent.
 *
 * **And the language a link names.** The same fact — a client-side navigation
 * runs no `<head>` script — is why `?lang=si` on a `next/link` did nothing:
 * the only two readers of it run once per document, and every button on a
 * locale landing is such a link. So this is the third reader, on the one
 * component that already hears about navigations. It is the pathname that
 * triggers it and `window.location` that is read, not `useSearchParams()`:
 * that hook in the root layout would take every statically rendered page out
 * of prerendering for the sake of one parameter.
 *
 * Gated on `ready` here too, for a different reason: until the mount effect
 * has settled the first language, following a link would race it, and the
 * mount effect reads the same address anyway.
 */
function HtmlLanguage() {
  const { locale, ready } = useI18n();
  const pathname = usePathname();
  const followLink = useContext(LinkLanguageContext);
  const signedInSince = useContext(SignInContext);

  useEffect(() => {
    if (!ready) return;
    // `pathname` is not read below. It is what says a navigation happened.
    void pathname;
    let asked: Locale | null = null;
    try {
      asked = localeFromSearch(window.location.search);
    } catch {}
    if (asked) followLink(asked);
    // After the link, so a `?lang=` on the very page a sign-in lands on is
    // claimed first and the account read then stands down for it.
    signedInSince();
  }, [ready, pathname, followLink, signedInSince]);

  useEffect(() => {
    if (!ready) return;
    try {
      document.documentElement.setAttribute("lang", pageLanguage(pathname, locale));
      document.documentElement.setAttribute("data-lang", locale);
      document.body.setAttribute("lang", locale);
    } catch {}
  }, [ready, locale, pathname]);

  return null;
}

export const useI18n = () => useContext(LanguageContext);
