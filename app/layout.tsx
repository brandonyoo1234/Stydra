import type { Metadata } from "next";
import { Geist } from "next/font/google";
import "./globals.css";
import LoadingWrapper from "./loading-wrapper";

const geist = Geist({
  variable: "--font-geist-sans",
  subsets: ["latin"],
});

export const metadata: Metadata = {
  title: "Stydra",
  description: "The last study app you'll ever need.",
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
    <html lang="en" className={`${geist.variable} h-full antialiased`} style={{ background: "#0A1510" }}>
      <head>
        <link rel="icon" href="/favicon.ico" sizes="any" />
        <link rel="icon" href="/logo.png" type="image/png" />
        <link rel="apple-touch-icon" href="/logo.png" />
      </head>
      <body className="min-h-full flex flex-col" style={{ background: "#0A1510", color: "#F0FDF4" }}>
        <LoadingWrapper>{children}</LoadingWrapper>
      </body>
    </html>
  );
}