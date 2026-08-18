"use client";

import Link from "next/link";
import { useI18n } from "@/app/language-provider";

// The body of the 404. Client component so the copy follows the reader's
// language; colours come from CSS variables directly so it also follows the
// active theme.
//
// Split out of app/not-found.tsx, which is now a server component, because a
// client component cannot export `metadata` — and with none exported the 404
// wore the homepage's title, description and preview card. The markup did not
// change; it moved. See `failureMeta` in lib/public-pages.ts.
export default function NotFoundView() {
  const { t } = useI18n();
  return (
    <main
      id="main"
      tabIndex={-1}
      className="min-h-screen flex flex-col items-center justify-center px-6 text-center"
      style={{ background: "var(--bg)", color: "var(--text)" }}
    >
      <p
        className="font-display font-bold leading-none select-none"
        style={{
          fontSize: "clamp(6rem, 20vw, 11rem)",
          color: "transparent",
          WebkitTextStroke: "1.5px color-mix(in srgb, var(--primary) 55%, transparent)",
        }}
      >
        404
      </p>
      <h1 className="font-display text-2xl sm:text-3xl font-bold mt-2" style={{ color: "var(--text)" }}>
        {t("notFound.title")}
      </h1>
      <p className="mt-3 max-w-sm text-sm leading-relaxed" style={{ color: "var(--muted)" }}>
        {t("notFound.body")}
      </p>
      <div className="mt-8 flex flex-wrap items-center justify-center gap-3">
        <Link
          href="/"
          className="btn-glow rounded-full px-6 py-3 text-sm"
          style={{ background: "var(--primary)", color: "var(--primary-dark)", fontWeight: 600 }}
        >
          {t("common.backHome")}
        </Link>
        {/* /dashboard on a page a signed-out stranger reaches, deliberately —
            see the exemption in tests/public-exits.test.ts. "My packs" is a
            destination rather than a way out: the gate carries it through
            /auth?redirect=/dashboard, so signing in lands on the packs they
            asked for. The button beside it goes home for everyone. */}
        <Link
          href="/dashboard"
          className="btn-ghost rounded-full px-6 py-3 text-sm font-medium"
          style={{ border: "1px solid var(--border)", color: "var(--accent)" }}
        >
          {t("notFound.myPacks")}
        </Link>
      </div>
    </main>
  );
}
