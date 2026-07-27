import type { Metadata } from "next";
import { Geist, Bricolage_Grotesque, Noto_Sans_Sinhala, Noto_Sans_Devanagari } from "next/font/google";
import "./globals.css";
import LoadingWrapper from "./loading-wrapper";
import { ThemeProvider } from "./theme-provider";
import { LanguageProvider } from "./language-provider";
// Imported from ./config, not the i18n barrel, so the server layout doesn't
// pull the English dictionary in just to read a list of locale codes.
import { DEFAULT_LOCALE, LOCALES, STORAGE_KEY } from "@/lib/i18n/config";
import { THEMES } from "@/lib/themes";

// The pre-hydration script below swaps the favicon and the browser-chrome
// colour to match the saved theme, and it needs that mapping as a literal
// because it runs before any module does. Derived here rather than retyped
// inside the string: the hand-written version was already a list of filenames
// with nothing checking it against the themes it claimed to cover.
//
// [icon, background] per theme. The background is what `theme-color` paints:
// the address bar on Android Chrome, the status bar area on an installed PWA,
// and the window chrome on desktop Safari. It was pinned to forest's #0A1510,
// so a student on ember got a dark green bar above a dark orange app on every
// page — the one piece of the theme that never switched.
const THEME_CHROME = Object.fromEntries(
  Object.entries(THEMES).map(([name, t]) => [name, [t.icon, t.bg]])
);

const geist = Geist({
  variable: "--font-geist-sans",
  subsets: ["latin"],
});

const bricolage = Bricolage_Grotesque({
  variable: "--font-display",
  subsets: ["latin"],
  weight: ["400", "500", "600", "700", "800"],
});

// Non-Latin scripts Geist/Bricolage don't cover — layered into the body font
// stack (see globals.css) so each language's glyphs render where they appear.
//
// None of the four preload. Every @font-face here carries a unicode-range, so
// a browser fetches the file the moment it lays out a character in that script
// and never otherwise — which is the behaviour we want, and exactly the
// behaviour a preload link overrides. With preload on, Sinhala (130 KB) and
// Devanagari (121 KB) were pulled at high priority on the critical path of
// every page in the app, in every language, ahead of the JS and the images
// the page actually paints with. A quarter of a megabyte of glyphs for text
// that isn't on the screen.
//
// The cost is one round trip for readers who do need them: their font is
// discovered at layout rather than in the head, and font-display: swap shows
// the fallback until it lands.
const notoSinhala = Noto_Sans_Sinhala({
  variable: "--font-sinhala",
  subsets: ["sinhala"],
  weight: ["400", "500", "600", "700"],
  preload: false,
});

const notoDevanagari = Noto_Sans_Devanagari({
  variable: "--font-devanagari",
  subsets: ["devanagari"],
  weight: ["400", "500", "600", "700"],
  preload: false,
});

// Japanese and Chinese are deliberately absent. They were Noto_Sans_JP and
// Noto_Sans_SC here, and next/font paid for them the way it pays for any font:
// one @font-face per unicode-range subset, per weight, in a stylesheet linked
// from <head>. A Latin face is a handful of subsets. Japanese is 124 and
// Chinese is 101, so four weights each came to 902 rules — 750 KB of
// render-blocking CSS on every page, in every language, three times the size
// of the entire Tailwind output and larger than the JS of the marketing page
// it was delaying. `preload: false` stopped the .woff2 files downloading but
// not the declarations, which shipped regardless.
//
// So CJK uses the reader's own fonts, in globals.css — every OS ships a good
// one (Hiragino, Yu Gothic, PingFang, Microsoft YaHei, and Noto Sans CJK
// itself on Android and most Linux), which is why Japanese and Chinese sites
// overwhelmingly do the same. Sinhala and Devanagari stay web fonts above:
// one subset each, a few hundred bytes of CSS, and Windows coverage for them
// is not something to bet a reader's page on.

/** The homepage's generated card, reused as the default preview image. */
const SITE_CARD = {
  url: "/opengraph-image",
  width: 1200,
  height: 630,
  alt: "Stydra — Stop re-reading. Start remembering.",
};

export const metadata: Metadata = {
  metadataBase: new URL("https://stydra.xyz"),
  title: {
    default: "Stydra — Stop re-reading. Start remembering.",
    template: "%s · Stydra",
  },
  description:
    "Paste your notes, a PDF or a YouTube lecture and get flashcards, quizzes, a study guide and an audio recap in seconds — with spaced repetition that makes it stick.",
  openGraph: {
    type: "website",
    url: "https://stydra.xyz",
    siteName: "Stydra",
    title: "Stydra — Stop re-reading. Start remembering.",
    description:
      "Turn your notes into flashcards, quizzes and study guides in seconds. Spaced repetition, an AI tutor that knows your material, and audio recaps.",
    // Site-wide fallback card. `opengraph-image.tsx` is a per-segment
    // convention and is not inherited by siblings, so every public page except
    // the homepage was previewing as a bare line of text — the six that matter
    // now have their own (see lib/og-card.tsx) and this covers /privacy,
    // /terms and anything added later. A segment with its own file overrides
    // this; that precedence was checked in the built HTML, not assumed.
    images: [SITE_CARD],
  },
  twitter: {
    card: "summary_large_image",
    title: "Stydra — Stop re-reading. Start remembering.",
    description:
      "Turn your notes into flashcards, quizzes and study guides in seconds — and actually remember them on exam day.",
    // Not derived from openGraph.images — X reads its own namespace first, and
    // declaring summary_large_image without an image in it is what left the
    // card blank in the first place.
    images: [SITE_CARD],
  },
  manifest: "/manifest.json",
  appleWebApp: {
    capable: true,
    statusBarStyle: "black-translucent",
    title: "Stydra",
  },
  formatDetection: { telephone: false },
  // Icons are managed manually in <head> so the theme script can swap them safely
};

import { AUTH_TOKEN_PREFIX, AUTH_TOKEN_MARKER } from "@/lib/auth-hint";

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en" className={`${geist.variable} ${bricolage.variable} ${notoSinhala.variable} ${notoDevanagari.variable} h-full antialiased`} suppressHydrationWarning data-scroll-behavior="smooth">
      <head>
        {/* Prevent flash of wrong theme — runs before React hydrates */}
        <script
          dangerouslySetInnerHTML={{
            __html: `try{var __t=localStorage.getItem("stydra-theme");if(__t){document.documentElement.setAttribute("data-theme",__t);var __m=${JSON.stringify(THEME_CHROME)};var __c=__m[__t];if(__c){var __el=document.getElementById("app-favicon");if(__el){__el.href="/"+__c[0]+"?v="+__t;}else{var __lk=document.createElement("link");__lk.id="app-favicon";__lk.rel="icon";__lk.type="image/png";__lk.href="/"+__c[0];document.head.appendChild(__lk);}var __tc=document.getElementById("app-theme-color");if(__tc){__tc.content=__c[1];}}}}catch(e){}`,
          }}
        />
        {/*
          Set the saved language before hydration so text renders in the right
          script immediately. This matters most for Chinese: the default body
          font stack lists --font-jp ahead of --font-sc, and only the
          html[data-lang="zh"] rule flips that order. Without this running
          pre-hydration, a Chinese reader sees Japanese glyph forms for shared
          Han characters on first paint.

          The locale list is interpolated from lib/i18n/config so it cannot go
          stale — the previous hand-written version still only knew about "si"
          and "en" long after seven more languages shipped. The prefix matching
          mirrors detectLocale() in that same file.
        */}
        <script
          dangerouslySetInnerHTML={{
            __html: `try{var L=${JSON.stringify(LOCALES)};var g=localStorage.getItem(${JSON.stringify(STORAGE_KEY)});if(L.indexOf(g)<0){var n=(navigator.language||"").toLowerCase();g=${JSON.stringify(DEFAULT_LOCALE)};for(var i=0;i<L.length;i++){if(n.indexOf(L[i])===0){g=L[i];break;}}}document.documentElement.setAttribute("lang",g);document.documentElement.setAttribute("data-lang",g);}catch(e){}`,
          }}
        />
        {/*
          Optimistic answer to "is someone signed in?", before React hydrates.

          The homepage renders its signed-out marketing HTML on the server —
          that HTML is the only thing a crawler ever sees, and it's the first
          paint for every new visitor. But it's the wrong page for a returning
          user, and the component can't know which it is until it has read the
          session. So: guess here from the presence of a Supabase token, hide
          the marketing shell if the guess is "signed in" (globals.css), and let
          app/landing-page.tsx overwrite this attribute with the truth as soon
          as it has it. A guess that's wrong costs one frame; not guessing costs
          every signed-in visitor a flash of the sales page.

          The key shape is interpolated from lib/auth-hint.ts, where the same
          predicate is exported and tested — this decides whether the homepage
          is visible at all, and minified JS in a template literal is the worst
          possible place for that to be the only copy.
        */}
        <script
          dangerouslySetInnerHTML={{
            __html: `try{var P=${JSON.stringify(AUTH_TOKEN_PREFIX)},M=${JSON.stringify(AUTH_TOKEN_MARKER)},__a="out";for(var i=0;i<localStorage.length;i++){var k=localStorage.key(i);if(k&&k.indexOf(P)===0&&k.indexOf(M)>0){__a="in";break;}}document.documentElement.setAttribute("data-auth",__a);}catch(e){}`,
          }}
        />
        {/* Overwritten by the script above for a non-default theme, before
            first paint. Forest is the default, hence its icon here. */}
        <link id="app-favicon" rel="icon" href="/icon-forest.png" type="image/png" />
        {/* Home-screen icon on iOS — this one is displayed large, so it
            points at the full mark rather than the favicon. */}
        <link rel="apple-touch-icon" href="/logo.png" />
        <meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover" />
        <meta name="mobile-web-app-capable" content="yes" />
        <meta name="apple-mobile-web-app-capable" content="yes" />
        <meta name="apple-mobile-web-app-status-bar-style" content="black-translucent" />
        {/* Overwritten by the theme script above, and by ThemeProvider on every
            later switch. Forest is the default, hence its background here. */}
        <meta id="app-theme-color" name="theme-color" content={THEMES.forest.bg} />
      </head>
      <body className="min-h-full flex flex-col">
        <ThemeProvider>
          <LanguageProvider>
            <LoadingWrapper>{children}</LoadingWrapper>
          </LanguageProvider>
        </ThemeProvider>
      </body>
    </html>
  );
}
