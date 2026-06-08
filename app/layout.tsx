import type { Metadata } from "next";
import { Geist } from "next/font/google";
import "./globals.css";
import LoadingWrapper from "./loading-wrapper";
import { ThemeProvider } from "./theme-provider";

const geist = Geist({
  variable: "--font-geist-sans",
  subsets: ["latin"],
});

export const metadata: Metadata = {
  title: "Stydra",
  description: "The last study app you'll ever need.",
  manifest: "/manifest.json",
  appleWebApp: {
    capable: true,
    statusBarStyle: "black-translucent",
    title: "Stydra",
  },
  formatDetection: { telephone: false },
  icons: {
    icon: [
      { url: "/favicon.ico" },
      { url: "/logo.png", type: "image/png" },
    ],
    apple: "/logo.png",
    shortcut: "/favicon.ico",
  },
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en" className={`${geist.variable} h-full antialiased`} suppressHydrationWarning>
      <head>
        {/* Prevent flash of wrong theme — runs before React hydrates */}
        <script
          dangerouslySetInnerHTML={{
            __html: `try{var __t=localStorage.getItem("stydra-theme");if(__t){document.documentElement.setAttribute("data-theme",__t);var __m={forest:"logo.png",ocean:"logo1.png",dusk:"logo2.png",ember:"logo3.png",arctic:"logo4.png"};var __l=__m[__t];if(__l){document.querySelectorAll("link[rel*='icon']").forEach(function(e){e.remove()});var __lk=document.createElement("link");__lk.rel="icon";__lk.type="image/png";__lk.href="/"+__l;document.head.appendChild(__lk);}}}catch(e){}`,
          }}
        />
        <link rel="icon" href="/logo.png" type="image/png" />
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
