"use client";

import Link from "next/link";
import { useI18n } from "@/app/language-provider";

/**
 * What somebody gets when they open a `/pack/<id>` link that isn't theirs.
 *
 * Until now: the Stydra header, "Loading pack…", and three seconds later the
 * sign-in form. A classmate handed a `/pack/` URL instead of a `/share/` one —
 * easy to do, it is what sits in the address bar while you study — met a login
 * wall with nothing anywhere saying what they had been sent, or that a link
 * which opens without an account exists at all. The `/share/` path already
 * handles its own dead ends properly; this was the door next to it with no
 * sign on it.
 *
 * It asks nothing of the database, which is what makes it safe: the same words
 * for a real private pack and for an id that was never a pack, so the page
 * cannot be used to find out which ids exist.
 *
 * Two ways out, because two different people arrive here. The stranger wants
 * the thing they were shown and gets the demo, which really does open with no
 * account. The owner whose session lapsed mid-visit wants back in, and the
 * sign-in link carries the pack they were reading, so they land on it rather
 * than on a dashboard.
 */
export default function PackNotYours({ signIn }: { signIn: string }) {
  const { t } = useI18n();
  return (
    <main
      id="main"
      tabIndex={-1}
      className="min-h-screen flex flex-col items-center justify-center px-6 text-center"
      style={{ background: "var(--bg)", color: "var(--text)" }}
    >
      <h1 className="font-display text-2xl sm:text-3xl font-bold" style={{ color: "var(--text)" }}>
        {t("pack.notYoursTitle")}
      </h1>
      <p className="mt-3 max-w-sm text-sm leading-relaxed" style={{ color: "var(--prose)" }}>
        {t("pack.notYoursBody")}
      </p>
      {/* `min-h-11` on both: `px-5 py-2.5` alone renders 39px, and the person
          reading this was handed a link on a phone. Measured on the deployed
          page at 375px, not read off the classes. */}
      <div className="mt-8 flex flex-wrap items-center justify-center gap-3">
        <Link
          href="/try"
          className="btn-glow inline-flex min-h-11 items-center justify-center px-5 py-2.5 text-sm">
          {t("landing.nav.tryFree")}
        </Link>
        <Link
          href={signIn}
          className="btn-ghost inline-flex min-h-11 items-center justify-center px-5 py-2.5 text-sm">
          {t("landing.nav.login")}
        </Link>
      </div>
    </main>
  );
}
