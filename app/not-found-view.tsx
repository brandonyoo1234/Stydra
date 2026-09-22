"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useI18n } from "@/app/language-provider";
import { isSharePath } from "@/lib/protected-routes";

// The body of the 404. Client component so the copy follows the reader's
// language; colours come from CSS variables directly so it also follows the
// active theme.
//
// Split out of app/not-found.tsx, which is now a server component, because a
// client component cannot export `metadata` — and with none exported the 404
// wore the homepage's title, description and preview card. The markup did not
// change; it moved. See `failureMeta` in lib/public-pages.ts.
//
// Two screens, because two different people arrive. The ordinary 404 is read
// by somebody who already has packs here — a mistyped address, a link that
// moved — and the words below are written for them: "your packs are safe", and
// a button to them.
//
// A dead `/share/` link is not that. app/share/[share_id]/page.tsx calls
// `notFound()` when the share id has been revoked or was never one, so the
// person who lands here is a classmate holding a link somebody sent them, with
// no account and nothing in it. Telling them their packs are safe names
// something they do not have, and "My packs" sends them to a sign-in form for
// an account they never made — the exact failure tests/public-exits.test.ts
// exists to catch, arriving on the one 404 in the app that carries traffic we
// paid nothing for and cannot replace.
//
// So that path gets the share screen's own words. Deliberately borrowed rather
// than written again: `share.notFound` and `share.ctaButton` are already what
// app/share/[share_id]/SharePackView.tsx says when a pack is unshared while
// somebody is reading it, and the two ways to meet the same dead link should
// not say two different things. Only the middle sentence is new.
export default function NotFoundView() {
  const { t } = useI18n();
  // The documented way to vary a 404 by path: `not-found.js` takes no props,
  // and the Next docs say to reach for a client hook when the screen depends
  // on where the reader was going (01-app/03-api-reference/03-file-conventions/
  // not-found.md).
  const shared = isSharePath(usePathname());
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
        {shared ? t("share.notFound") : t("notFound.title")}
      </h1>
      <p className="mt-3 max-w-sm text-sm leading-relaxed" style={{ color: "var(--prose)" }}>
        {shared ? t("notFound.sharedBody") : t("notFound.body")}
      </p>
      {/* `min-h-11` on all of them: `px-5 py-2.5` alone renders 39px, measured
          on the deployed page at 375px. A 404 is reached by accident, from a
          link somebody else wrote, more often than any screen in the app is
          reached on purpose — and a dead `/share/` link lands here, on a phone,
          in a message thread. */}
      <div className="mt-8 flex flex-wrap items-center justify-center gap-3">
        {shared ? (
          <>
            <Link
              href="/try"
              className="btn-glow inline-flex min-h-11 items-center justify-center px-5 py-2.5 text-sm"
            >
              {t("share.ctaButton")}
            </Link>
            <Link
              href="/"
              className="btn-ghost inline-flex min-h-11 items-center justify-center px-5 py-2.5 text-sm"
            >
              {t("common.backHome")}
            </Link>
          </>
        ) : (
          <>
            <Link
              href="/"
              className="btn-glow inline-flex min-h-11 items-center justify-center px-5 py-2.5 text-sm"
            >
              {t("common.backHome")}
            </Link>
            {/* /dashboard on a page a signed-out stranger reaches, deliberately
                — see the exemption in tests/public-exits.test.ts. "My packs" is
                a destination rather than a way out: the gate carries it through
                /auth?redirect=/dashboard, so signing in lands on the packs they
                asked for. It is not offered on the share branch, where the
                reader has no packs to be carried to.

                Both branches spell their hrefs out, and neither is folded into
                a `href={shared ? … : …}`. That ternary was written first and it
                typechecked, built, and passed lint — and turned this file's
                exemption above into an excuse for a link the scan could no
                longer see, because the scan reads `href="…"` literals. A guard
                that reads source text is blinded by an expression, and the
                blinding is silent. Four literals cost four lines. */}
            <Link
              href="/dashboard"
              className="btn-ghost inline-flex min-h-11 items-center justify-center px-5 py-2.5 text-sm"
            >
              {t("notFound.myPacks")}
            </Link>
          </>
        )}
      </div>
    </main>
  );
}
