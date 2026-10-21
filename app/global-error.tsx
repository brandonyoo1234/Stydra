"use client";

/**
 * Last-resort boundary: catches errors thrown by the ROOT LAYOUT itself, which
 * `app/error.tsx` cannot see (error.js does not wrap the layout in its own
 * segment). When active this file REPLACES the root layout, so it has to supply
 * its own <html>/<body> — and it cannot assume globals.css, the fonts, or the
 * theme variables ever loaded, since a failure in any of those is one of the
 * reasons we'd be here.
 *
 * Therefore: no imports beyond React, no CSS classes, no theme vars, and no
 * i18n module. Every colour is a literal matching the default (forest) theme
 * and every string is a literal copy of the dictionary — deliberately copies
 * rather than imports, because a module that fails to evaluate is one of the
 * reasons we'd be rendering this. Both copies are checked against the real
 * thing in tests: tests/theme-contrast.test.ts for the palette, which is how
 * the body text here was found still carrying the pre-contrast-fix --muted,
 * and tests/global-error.test.ts for the strings.
 * This page's only job is to never be blank.
 */

import { useEffect, useSyncExternalStore } from "react";

/**
 * The five strings, verbatim from every dictionary.
 *
 * This is the screen a student sees when the app has broken hardest, and the
 * sentence that matters on it is the one about their work. It was English to
 * everyone, on a page every locale but one cannot read — including Sinhala,
 * which is most of who reads it.
 *
 * What that sentence is allowed to say is fixed by what put this screen up:
 * something threw. Nothing here read a row or watched a write settle, so `body`
 * carries only the conditional — work that finished saving is still on the
 * server — and never that nothing was lost. tests/crash-claim.test.ts holds
 * that line for this copy as well as for the dictionary it is copied from.
 *
 * The keys are `errors.title`, `errors.body`, `errors.retry`,
 * `errors.reference` and `common.backHome`. tests/global-error.test.ts fails if
 * this table drifts from them or misses a locale, so the dictionary stays the
 * source of truth without this file having to load it.
 */
const TEXT = {
  en: {
    title: "Something went wrong.",
    body: "Stydra hit an unexpected error. Work that finished saving is still on the server.",
    retry: "Try again",
    reference: "Reference",
    home: "Back to home",
  },
  es: {
    title: "Algo salió mal.",
    body: "Stydra encontró un error inesperado. El trabajo que terminó de guardarse sigue en el servidor.",
    retry: "Reintentar",
    reference: "Referencia",
    home: "Volver al inicio",
  },
  fr: {
    title: "Une erreur est survenue.",
    body: "Stydra a rencontré une erreur inattendue. Ce qui a fini d’être enregistré est toujours sur le serveur.",
    retry: "Réessayer",
    reference: "Référence",
    home: "Retour à l’accueil",
  },
  pt: {
    title: "Algo deu errado.",
    body: "O Stydra encontrou um erro inesperado. O que terminou de ser salvo continua no servidor.",
    retry: "Tentar de novo",
    reference: "Referência",
    home: "Voltar ao início",
  },
  de: {
    title: "Etwas ist schiefgelaufen.",
    body: "Bei Stydra ist ein unerwarteter Fehler aufgetreten. Was fertig gespeichert wurde, liegt weiterhin auf dem Server.",
    retry: "Erneut versuchen",
    reference: "Referenz",
    home: "Zurück zur Startseite",
  },
  hi: {
    title: "कुछ गलत हो गया।",
    body: "Stydra में एक अप्रत्याशित त्रुटि आई। जो सहेजा जा चुका था, वह सर्वर पर मौजूद है।",
    retry: "फिर से कोशिश करें",
    reference: "संदर्भ",
    home: "होम पर वापस",
  },
  zh: {
    title: "出了点问题。",
    body: "Stydra 遇到了意外错误。已经保存完成的内容仍在服务器上。",
    retry: "重试",
    reference: "参考编号",
    home: "返回首页",
  },
  ja: {
    title: "問題が発生しました。",
    body: "Stydra で予期しないエラーが発生しました。保存が完了した内容はサーバーに残っています。",
    retry: "再試行",
    reference: "参照番号",
    home: "ホームへ戻る",
  },
  ko: {
    title: "문제가 발생했습니다.",
    body: "Stydra에서 예기치 않은 오류가 발생했습니다. 저장이 완료된 내용은 서버에 그대로 있습니다.",
    retry: "다시 시도",
    reference: "참조 번호",
    home: "홈으로 돌아가기",
  },
  si: {
    title: "යම් දෙයක් වැරදී ගියා.",
    body: "Stydra හි අනපේක්ෂිත දෝෂයක් ඇති විය. සුරැකීම සම්පූර්ණ වූ දේ තවමත් සේවාදායකයේ ඇත.",
    retry: "නැවත උත්සාහ කරන්න",
    reference: "යොමුව",
    home: "මුල් පිටුවට",
  },
} as const;

type Lang = keyof typeof TEXT;

/** Mirrors lib/i18n/config: the query param, the storage key, the fallback. */
const LANG_PARAM = "lang";
const STORAGE_KEY = "stydra-lang";
const DEFAULT: Lang = "en";

const isLang = (v: string | null | undefined): v is Lang => !!v && v in TEXT;

/**
 * The same order of preference as lib/i18n/pre-hydration.ts — a link that names
 * a language, then the stored choice, then the browser — reimplemented rather
 * than imported, for the reason at the top of the file. Each step gets its own
 * try: a storage read throws in some privacy modes, and this is the one screen
 * with nothing left to fall back to if a second thing goes wrong.
 */
function detect(): Lang {
  try {
    const q = new URLSearchParams(location.search).get(LANG_PARAM);
    const tag = q?.trim().toLowerCase().split(/[-_]/)[0];
    if (isLang(tag)) return tag;
  } catch {}
  try {
    const saved = localStorage.getItem(STORAGE_KEY);
    if (isLang(saved)) return saved;
  } catch {}
  try {
    const nav = (navigator.language || "").toLowerCase();
    // No locale code is a prefix of another, so the order here doesn't matter.
    for (const l of Object.keys(TEXT) as Lang[]) if (nav.startsWith(l)) return l;
  } catch {}
  return DEFAULT;
}

// getSnapshot is called on every render and compared by identity, so it has to
// hand back the same value each time — and detect() reads three globals, which
// is work this screen should do once.
let cached: Lang | null = null;
const snapshot = (): Lang => (cached ??= detect());
const serverSnapshot = (): Lang => DEFAULT;
const subscribe = () => () => {};

/**
 * A chunk that failed to download — lib/chunk-error.ts's `isChunkLoadError`,
 * copied rather than imported for the reason at the top of the file;
 * tests/chunk-load-recovery.test.ts holds the two to the same answers.
 *
 * It matters most here. The tutor chrome mounts from the root layout's
 * loading wrapper, so a chunk the layout's tree could not fetch landed on this
 * screen, and `unstable_retry()` re-rendered into the same failure: the build's
 * runtime keeps a failed chunk's rejection for the life of the tab and never
 * requests the file again. Measured on main, a hard load of /dashboard with
 * that chunk dropped once: this screen, and Try again made 0 new requests. A
 * reload is a fresh runtime. On a press only — never on its own, which offline
 * would turn into a loop.
 */
const CHUNK_MESSAGE =
  /Failed to load chunk|Loading chunk .* failed|Loading CSS chunk .* failed|error loading dynamically imported module|Failed to fetch dynamically imported module|Importing a module script failed/i;
function isChunkLoadError(e: unknown): boolean {
  if (!e || typeof e !== "object") return false;
  const { name, message } = e as { name?: unknown; message?: unknown };
  if (name === "ChunkLoadError") return true;
  return typeof message === "string" && CHUNK_MESSAGE.test(message);
}

export default function GlobalError({
  error,
  unstable_retry,
}: {
  error: Error & { digest?: string };
  unstable_retry: () => void;
}) {
  // Not useState + useEffect: this renders on the server too, and rendering
  // English there and switching once mounted is exactly what the server
  // snapshot is for. Nothing is fetched, so there is no failure mode between
  // the two paints — the strings are already in this file.
  const lang = useSyncExternalStore(subscribe, snapshot, serverSnapshot);
  const t = TEXT[lang];

  useEffect(() => {
    console.error("[stydra] global error", { digest: error.digest, message: error.message });
  }, [error]);

  return (
    // `lang` earns more here than on a normal page: with globals.css possibly
    // never loaded there is no font stack but the system one, and system-ui is
    // what picks a Sinhala or a Japanese face off the device.
    //
    // The scheme is said twice, as the root layout says it: this file replaces
    // that layout, so its viewport export's <meta name="color-scheme"> is gone
    // with it, and `color-scheme: dark` on :root is in a sheet this page cannot
    // count on. Without either the browser drew the scrollbar, the focus ring
    // and the button's own chrome for a light page, on #121A16.
    <html lang={lang} style={{ colorScheme: "dark" }}>
      <head>
        <meta name="color-scheme" content="dark" />
      </head>
      <body
        style={{
          margin: 0,
          minHeight: "100vh",
          display: "flex",
          flexDirection: "column",
          alignItems: "center",
          justifyContent: "center",
          padding: "0 1.5rem",
          textAlign: "center",
          background: "#121A16",
          color: "#D6E0D9",
          fontFamily:
            "ui-sans-serif, system-ui, -apple-system, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif",
        }}
      >
        <title>{`${t.title} — Stydra`}</title>

        <div
          style={{
            height: "3.5rem",
            width: "3.5rem",
            borderRadius: "1rem",
            display: "flex",
            alignItems: "center",
            justifyContent: "center",
            marginBottom: "1.5rem",
            fontSize: "1.5rem",
            background: "rgba(16, 185, 129, 0.1)",
            border: "1px solid #304038",
          }}
          aria-hidden
        >
          ⚠️
        </div>

        <h1 style={{ fontSize: "1.75rem", fontWeight: 700, margin: 0 }}>{t.title}</h1>
        <p
          style={{
            marginTop: "0.75rem",
            maxWidth: "24rem",
            fontSize: "0.875rem",
            lineHeight: 1.6,
            color: "#81A090",
          }}
        >
          {t.body}
        </p>

        <div
          style={{
            marginTop: "2rem",
            display: "flex",
            flexWrap: "wrap",
            gap: "0.75rem",
            justifyContent: "center",
          }}
        >
          <button
            onClick={() => (isChunkLoadError(error) ? window.location.reload() : unstable_retry())}
            style={{
              borderRadius: "9999px",
              padding: "0.75rem 1.5rem",
              fontSize: "0.875rem",
              fontWeight: 600,
              background: "#5FA986",
              color: "#121A16",
              border: "none",
              cursor: "pointer",
            }}
          >
            {t.retry}
          </button>
          {/* eslint-disable-next-line @next/next/no-html-link-for-pages -- a hard navigation is deliberate here: it rebuilds the app shell the error came from. */}
          <a
            href="/"
            style={{
              borderRadius: "9999px",
              padding: "0.75rem 1.5rem",
              fontSize: "0.875rem",
              fontWeight: 500,
              border: "1px solid #304038",
              color: "#5FA986",
              textDecoration: "none",
            }}
          >
            {t.home}
          </a>
        </div>

        {error.digest && (
          <p
            style={{
              marginTop: "2rem",
              fontSize: "11px",
              fontFamily: "ui-monospace, SFMono-Regular, Menlo, monospace",
              // No opacity. This screen is what a student sees when the root
              // layout itself throws, the digest is the only handle support has
              // to find it in the logs, and they have to read 11px of it off
              // the screen to quote it. Faded it sat at 3.6:1.
              color: "#81A090",
            }}
          >
            {t.reference}: {error.digest}
          </p>
        )}
      </body>
    </html>
  );
}
