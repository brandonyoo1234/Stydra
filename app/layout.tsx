import type { Metadata, Viewport } from "next";
import { Geist, Geist_Mono, Bricolage_Grotesque, Noto_Sans_Sinhala, Noto_Sans_Devanagari } from "next/font/google";
import "./globals.css";
import LoadingWrapper from "./loading-wrapper";
import { ThemeProvider } from "./theme-provider";
import { LanguageProvider } from "./language-provider";
import ConsentStrip from "@/components/ConsentStrip";
// The deep path, not the i18n barrel: the barrel re-exports the English
// dictionary, and this server layout only needs the list of locale codes.
import { preHydrationLanguageScript } from "@/lib/i18n/pre-hydration";
import { preHydrationThemeScript } from "@/lib/theme-boot";
import { preHydrationInstallScript } from "@/lib/install-boot";
import { preHydrationPixelScript } from "@/lib/pixel-boot";
import { SITE_CARD, SITE_NAME, SITE_ORIGIN } from "@/lib/public-pages";

const geist = Geist({
  variable: "--font-geist-sans",
  subsets: ["latin"],
});

// Not preloaded. It was the one face in the head of every page — /auth and
// /try included — that neither page paints with before it hydrates: /auth
// never does, and /try sets a card's number in it once a pack exists and, in
// an in-app browser, the page address in the open-in-browser hint below the
// footer, which mounts only after hydration. The landing page uses it only in
// the small aria-hidden app preview and further down. A preload is a 23 KB
// high-priority fetch racing the JS an advert's visitor is waiting on; without
// one the browser fetches it when it first lays out a mono glyph, and swap
// shows the metric-adjusted fallback until then.
const geistMono = Geist_Mono({
  variable: "--font-geist-mono",
  subsets: ["latin"],
  preload: false,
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
  // With `swap`, the first layout happens before Noto arrives. Without a named
  // fallback, every Sinhala run then asks the OS for a font. That lookup cost
  // /si about 650 ms of first layout at 4x CPU. This is the face the lookup
  // returned on Apple platforms. The first name is that face resized to Noto's
  // width (globals.css), so the page does not rewrap when Noto lands (on
  // macOS and iOS only: Android has no such face, and is unchanged); the
  // second is the plain face, for a browser whose local() does not find the
  // system files by the names the first one gives. See
  // lib/i18n/sinhala-fonts.ts, whose test holds these literals to
  // SINHALA_FALLBACK_FAMILY and SINHALA_SYSTEM_FAMILY. next/font needs literals.
  fallback: ["Stydra Sinhala Fallback", "Sinhala Sangam MN"],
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

// What a share card says under the title on every page that writes no
// description of its own: /auth, /upgrade, /upload, the dashboard and the rest
// of the signed-in app. One sentence, written once, because `openGraph` and
// `twitter` are two blocks a page inherits separately and X reads its own
// first. They were two literals, and when the Open Graph one was rewritten the
// other was not, so 22 prerendered pages went out with one line for Facebook,
// iMessage and Slack and an older one for X. tests/twitter-description.test.ts
// holds both blocks to this name.
const SHARE_DESCRIPTION =
  "Turn your notes into flashcards, quizzes and study guides in seconds. Spaced repetition, an AI tutor that knows your cards, and audio recaps.";

export const metadata: Metadata = {
  // The origin the sitemap submits and every canonical resolves against,
  // from the one place it is written down. A domain change that missed this
  // line would leave every `alternates.canonical` in the app pointing at the
  // old host at once.
  metadataBase: new URL(SITE_ORIGIN),
  title: {
    default: "Stydra — Stop re-reading. Start remembering.",
    template: "%s · Stydra",
  },
  description:
    "Paste your notes, a PDF or a YouTube lecture and get flashcards, quizzes, a study guide and an audio recap in seconds — with spaced repetition that makes it stick.",
  openGraph: {
    type: "website",
    // No `url`. This block is the fallback for every page that writes no
    // `openGraph` of its own, and `og:url` is the one field in it that can only
    // ever be true of a single page — it names the address the preview is *of*.
    // It used to say SITE_ORIGIN here, which meant /privacy and /terms each went
    // out with a canonical pointing at themselves and an og:url pointing at the
    // homepage. See `shareMeta` in lib/public-pages.ts, which is where a page
    // states its own.
    siteName: SITE_NAME,
    title: "Stydra — Stop re-reading. Start remembering.",
    description: SHARE_DESCRIPTION,
    // Site-wide fallback card, for the pages that write no `openGraph` of
    // their own — /auth, and anything added later. It does NOT reach a page
    // that writes one: this whole block is replaced, images included, which is
    // why `shareMeta` states the card itself for the public pages whose
    // segment generates none. See lib/public-pages.ts.
    images: [SITE_CARD],
  },
  twitter: {
    card: "summary_large_image",
    title: "Stydra — Stop re-reading. Start remembering.",
    description: SHARE_DESCRIPTION,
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
  // Next renders `mobile-web-app-capable`, `apple-mobile-web-app-title` and
  // `apple-mobile-web-app-status-bar-style` from `appleWebApp` above. The older
  // `apple-mobile-web-app-capable` it does not, so it is stated here — not by
  // hand in <head>, which is where it used to sit surrounded by tags this
  // object was already emitting a second copy of.
  other: { "apple-mobile-web-app-capable": "yes" },
  // Meta's domain verification, which is a portfolio-level claim on stydra.xyz
  // rather than anything about this page. It gates aggregated event
  // measurement — without it, iOS traffic is attributed under Meta's own
  // default priority instead of ours — and it is a prerequisite for the
  // conversion events in `lib/capi.ts` being usable for optimisation at all.
  //
  // Stated here rather than as a DNS TXT record because both are offered and
  // only one of them lives with the code. It is a public token by design: it
  // proves control of the domain to a crawler that can read the page, so it is
  // not a secret and does not belong in the environment.
  verification: {
    // Google Search Console's ownership token for the https://stydra.xyz
    // URL-prefix property. Until this verified, the site had no property at
    // all: no sitemap could be submitted, no indexing could be requested, and
    // the nine locale homepages and the search landing pages were waiting on a
    // crawler that had never been told they existed.
    //
    // The meta tag rather than the offered `googlebf03fe5389296e43.html` file
    // for the same reason the Facebook token below is a tag: the file is a
    // second copy of a fact this object already states, dropped in `public/`
    // where nothing connects it to the property it proves. Google keeps
    // checking after verification, so removing this un-verifies the property
    // — it is load-bearing, not a one-time step.
    google: "rBd4f9OJRhp8TVlDweTbL_4Wj4O_sf1Fad7wYJb7nBw",
    other: { "facebook-domain-verification": "mnbl5ig8g654zx2b68xvwhh834wa36" },
  },
  // Icons are managed manually in <head> so the theme script can swap them safely
};

// The viewport, stated once, and stated through the Metadata API — because Next
// emits a <meta name="viewport"> whether or not this export exists, and a
// second one written by hand in the JSX below does not add to that tag, it
// replaces it.
//
// This head used to hand-write `width=device-width, initial-scale=1,
// viewport-fit=cover` and export nothing, so all 29 pages that render this
// layout shipped that tag followed by Next's own `width=device-width,
// initial-scale=1`. A browser does not merge the two. Measured in Blink: a
// document whose first viewport tag says `initial-scale=3` and whose second
// omits initial-scale altogether renders at scale 1 — the later tag replaces
// the entire description and every key it leaves out returns to its default.
// `viewport-fit` defaults to `auto`, so the cover this app asked for was
// discarded on every page, on every phone, in every build.
//
// Which matters because the app is built on top of it. --safe-top, --safe-bottom,
// --safe-left and --safe-right in globals.css are env(safe-area-inset-*), and
// those resolve to their 0px fallback in anything but cover; .bottom-nav and
// .has-bottom-nav pad themselves with --safe-bottom, as do
// components/InstallPrompt.tsx and app/loading-wrapper.tsx. So does
// `apple-mobile-web-app-status-bar-style: black-translucent` above, which asks
// iOS to draw its status bar over an installed Stydra and leaves the page
// responsible for keeping its own top clear of the clock.
export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  viewportFit: "cover",
  // Every theme in lib/themes.ts is dark, and the browser draws its own parts
  // (the calendar glyph of a date field, an autofilled login field, the canvas
  // before the stylesheet lands) for a light page unless it is told.
  // Next writes this as <meta name="color-scheme" content="dark">, which is
  // read before any CSS; `color-scheme: dark` on :root in globals.css is the
  // same statement for everything painted after. Dark only: there is no light
  // theme to fall back to, so this is not `dark light`.
  colorScheme: "dark",
  // What the soft keyboard is allowed to do to the page. The default is
  // `resizes-visual`: the keyboard shrinks the *visual* viewport and leaves the
  // layout viewport the size it was, so `100dvh` and `position: fixed` — both
  // measured against the layout viewport — go on describing a screen the
  // keyboard is now covering the bottom third of. The tutor's mobile sheet is
  // exactly that shape (app/ai-tutor-chrome.tsx), and its text box sits on its
  // bottom edge, so on Android the keyboard came up over the one control the
  // student had just tapped.
  //
  // `resizes-content` makes the keyboard shrink the layout viewport too, which
  // is the whole fix on Android Chrome. It is not the fix on iOS: WKWebView —
  // Instagram's browser, and where the advertising sends everybody — ignores
  // this and resizes only the visual viewport. That half is handled in the
  // sheet itself, which reads `window.visualViewport` directly; this keeps the
  // two halves from fighting, because on a browser that honours this the
  // visual and layout viewports end up agreeing and the sheet's offset is 0.
  interactiveWidget: "resizes-content",
};

import { AUTH_TOKEN_PREFIX, AUTH_TOKEN_MARKER } from "@/lib/auth-hint";

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  // Empty string with no pixel configured, and the head below renders nothing
  // for it. Computed once so the two readings cannot differ.
  const pixelScript = preHydrationPixelScript();
  return (
    <html lang="en" className={`${geist.variable} ${geistMono.variable} ${bricolage.variable} ${notoSinhala.variable} ${notoDevanagari.variable} h-full antialiased`} suppressHydrationWarning data-scroll-behavior="smooth">
      <head>
        {/*
          Settle the theme before hydration: the data-theme attribute the CSS
          variables hang off, the tab icon, and the colour the browser paints
          its own chrome with. Lives in lib/theme-boot.ts, next to the
          constants app/theme-provider.tsx has to agree with and the test that
          runs the two against each other.

          It creates the icon link and the theme-color meta; neither is
          rendered here, on purpose. React hoists head tags and matches them
          on hydration by their attributes, so a script that has edited one
          leaves nothing to match and gets a second copy — holding whatever
          default the server rendered. See the header of lib/theme-boot.ts.
        */}
        <script dangerouslySetInnerHTML={{ __html: preHydrationThemeScript() }} />
        {/*
          Settle the language before hydration, so text is drawn in the right
          script on the first paint rather than the second. Lives in
          lib/i18n/pre-hydration.ts, where it is built from the same locale
          list as everything else and is executed by a test against the
          provider it has to agree with.
        */}
        <script dangerouslySetInnerHTML={{ __html: preHydrationLanguageScript() }} />
        {/*
          Catch the browser's install offer. Chromium fires
          beforeinstallprompt once and never replays it, and it arrives long
          before components/InstallPrompt.tsx mounts — that component waits out
          the splash. Measured on a production build: the event at 77ms, the
          listener at 1.2s, the one-tap install gone. So the listener goes
          here, and the component reads what it caught. Lives in
          lib/install-boot.ts with the rules it shares with the component.
        */}
        <script dangerouslySetInnerHTML={{ __html: preHydrationInstallScript() }} />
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
        {/*
          The Meta pixel, when there is one to load. `preHydrationPixelScript`
          returns "" with NEXT_PUBLIC_META_PIXEL_ID unset, and the `&&` below
          renders no element for an empty string — so an unconfigured
          deployment's head is byte-for-byte the one this app shipped before
          the pixel existed, which is every deployment until the owner sets
          that variable.

          It turns Meta's `autoConfig` off before it calls `init`, and that
          ordering is load-bearing rather than tidy: left on, the library fires
          its own automatic events — button clicks, form submissions, microdata
          scraped off the page — from whatever route the student happens to be
          on, and each of those requests carries that route's full URL. The
          rules about which pages the pixel may see live in lib/pixel-boot.ts
          and are worth nothing while a second set of calls is being made by
          somebody else's code. See the header of that file.
        */}
        {pixelScript !== "" && (
          <script dangerouslySetInnerHTML={{ __html: pixelScript }} />
        )}
        {/* Home-screen icon on iOS — this one is displayed large, so it
            points at the full mark rather than the favicon. */}
        <link rel="apple-touch-icon" href="/logo.png" />
      </head>
      {/*
        Two languages, because a page is not always in the language its reader
        picked. <html lang> is the document's own — English on the seven routes
        in ENGLISH_ONLY_PATHS whatever was chosen, which is what WCAG 3.1.1 and
        anything else reading the document asks for. <body lang> is the reader's,
        and everything the app draws around the page inherits it: the skip link,
        the bottom nav, the tutor, the install banner are all translated on every
        route. app/loading-wrapper.tsx puts the document's language back on the
        one element that holds the page.

        Both start as "en" and are corrected by app/language-provider.tsx once
        the dictionary is in. That is not a placeholder — it is what the server
        actually rendered, since the provider starts on DEFAULT_LOCALE. <html> is
        additionally settled before first paint by the head script above, because
        the font stack hangs off it; <body> can't be, as it does not exist yet
        when a script in <head> runs.
      */}
      <body lang="en" className="min-h-full flex flex-col">
        <ThemeProvider>
          <LanguageProvider>
            <LoadingWrapper>{children}</LoadingWrapper>
            {/*
              Outside the wrapper and after it, because the strip is not part of
              any page: it is fixed to the viewport, it must survive every
              client-side navigation without remounting, and it must not be
              inside the element the splash screen covers. Inside
              LanguageProvider because it is a sentence somebody has to read in
              their own language, and a client component in a server layout is
              only a boundary, not a cost — it renders nothing at all for the
              visitors who have no consent question to answer, which is
              everybody outside the EEA and the UK.
            */}
            <ConsentStrip />
          </LanguageProvider>
        </ThemeProvider>
      </body>
    </html>
  );
}
