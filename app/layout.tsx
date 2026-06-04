import type { Metadata } from "next";
import { Geist } from "next/font/google";
import "./globals.css";
import LoadingWrapper from "./loading-wrapper";

const geist = Geist({
  variable: "--font-geist-sans",
  subsets: ["latin"],
});

export const metadata: Metadata = {
  title: "Memora — Study smarter. Remember everything.",
  description: "Paste your notes and Memora turns them into flashcards, quizzes and study packs instantly.",
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en" className={`${geist.variable} h-full antialiased`} style={{ background: "#0A1510" }}>
      <body className="min-h-full flex flex-col" style={{ background: "#0A1510", color: "#F0FDF4" }}>
        <LoadingWrapper>{children}</LoadingWrapper>
      </body>
    </html>
  );
}