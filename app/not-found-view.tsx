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
      <p className="mono text-sm" style={{ color: "var(--muted)" }}>
        404
      </p>
      <h1 className="font-display text-3xl sm:text-4xl font-bold mt-3" style={{ color: "var(--text)" }}>
        {t("notFound.title")}
      </h1>
      <p className="mt-3 max-w-sm text-sm leading-relaxed" style={{ color: "var(--prose)" }}>
        {t("notFound.body")}
      </p>
      {/* `min-h-11` on both: `px-5 py-2.5` alone renders 39px, measured on the
          deployed page at 375px. A 404 is reached by accident, from a link
          somebody else wrote, more often than any screen in the app is reached
          on purpose — and a dead `/share/` link lands here. */}
      <div className="mt-8 flex flex-wrap items-center justify-center gap-3">
        <Link
          href="/"
          className="btn-glow inline-flex min-h-11 items-center justify-center px-5 py-2.5 text-sm"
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
          className="btn-ghost inline-flex min-h-11 items-center justify-center px-5 py-2.5 text-sm"
        >
          {t("notFound.myPacks")}
        </Link>
      </div>
    </main>
  );
}
