import type { Metadata } from "next";
import { Geist, Bricolage_Grotesque } from "next/font/google";
import "./globals.css";
import LoadingWrapper from "./loading-wrapper";
import { ThemeProvider } from "./theme-provider";

const geist = Geist({
  variable: "--font-geist-sans",
  subsets: ["latin"],
});

const bricolage = Bricolage_Grotesque({
  variable: "--font-display",
  subsets: ["latin"],
  weight: ["400", "500", "600", "700", "800"],
});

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
  },
  twitter: {
    card: "summary_large_image",
    title: "Stydra — Stop re-reading. Start remembering.",
    description:
      "Turn your notes into flashcards, quizzes and study guides in seconds — and actually remember them on exam day.",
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

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en" className={`${geist.variable} ${bricolage.variable} h-full antialiased`} suppressHydrationWarning>
      <head>
        {/* Prevent flash of wrong theme — runs before React hydrates */}
        <script
          dangerouslySetInnerHTML={{
            __html: `try{var __t=localStorage.getItem("stydra-theme");if(__t){document.documentElement.setAttribute("data-theme",__t);var __m={forest:"logo.png",ocean:"logo1.png",dusk:"logo2.png",ember:"logo3.png",arctic:"logo4.png"};var __l=__m[__t];if(__l){var __el=document.getElementById("app-favicon");if(__el){__el.href="/"+__l+"?v="+Date.now();}else{var __lk=document.createElement("link");__lk.id="app-favicon";__lk.rel="icon";__lk.type="image/png";__lk.href="/"+__l;document.head.appendChild(__lk);}}}}catch(e){}`,
          }}
        />
        <link id="app-favicon" rel="icon" href="/logo.png" type="image/png" />
        <link rel="apple-touch-icon" href="/logo.png" />
        <meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover" />
        <meta name="mobile-web-app-capable" content="yes" />
        <meta name="apple-mobile-web-app-capable" content="yes" />
        <meta name="apple-mobile-web-app-status-bar-style" content="black-translucent" />
        <meta name="theme-color" content="#0A1510" />
      </head>
      <body className="min-h-full flex flex-col">
        <ThemeProvider>
          <LoadingWrapper>{children}</LoadingWrapper>
        </ThemeProvider>
      </body>
    </html>
  );
}
