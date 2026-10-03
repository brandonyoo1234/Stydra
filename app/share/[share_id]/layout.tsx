import { Suspense } from "react";
import { shareFirstPaintScript, shareFirstPaintStyle, shareFirstPaintTable } from "@/lib/i18n/first-paint-script";
import { coerceStoredCards } from "@/lib/pack-shape";
import { readShare } from "./read-share";

/**
 * The page, and after it the script that writes the reader's language into a
 * shared pack before the JavaScript arrives.
 *
 * The HTML is English for everyone: it is what a chat app's preview fetcher
 * reads, and nobody on the server knows who is reading. A friend whose phone
 * is in Sinhala, Korean or Hindi read "Sign up free", "Create free account"
 * and "Question" over every card from first paint until their dictionary had
 * loaded, about 2.3 s later on Fast 3G, and then watched every label change.
 * lib/i18n/first-paint.ts is the mechanism /auth, /invite, /try and / use;
 * SharePackView.tsx marks the words.
 *
 * The table is this pack's: "12 flashcards" is filled here, per language,
 * from the same read the page draws (`readShare` is cached per request) and
 * the same count the page hands the view. A dead link is the 404 page, which
 * none of these words are on, so it gets no script.
 *
 * After the page, so the words exist when the script runs, and in its own
 * Suspense boundary so its bytes are not in the HTML's shell and the page
 * does not wait on it; app/auth/layout.tsx says what that costs. The style is
 * /auth's font wait with the heading left in its display face: a Sinhala or
 * Hindi reader's web font waits for `load` here too.
 */
export default function ShareLayout({
  children,
  params,
}: {
  children: React.ReactNode;
  params: Promise<{ share_id: string }>;
}) {
  return (
    <>
      {children}
      <Suspense fallback={null}>
        <ShareFirstPaint params={params} />
      </Suspense>
    </>
  );
}

async function ShareFirstPaint({ params }: { params: Promise<{ share_id: string }> }) {
  const { share_id } = await params;
  const share = await readShare(share_id);
  if (share.status === "missing") return null;
  // The count the view draws: the length of the cards ./page.tsx hands it.
  const counts = share.status === "ok" ? { "share.flashcardCount": coerceStoredCards(share.pack.flashcards).length } : {};
  const table = await shareFirstPaintTable(counts);
  return (
    <>
      <style dangerouslySetInnerHTML={{ __html: shareFirstPaintStyle() }} />
      <script dangerouslySetInnerHTML={{ __html: shareFirstPaintScript(table) }} />
    </>
  );
}
