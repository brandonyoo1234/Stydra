import type { Metadata } from "next";
import { GET as readInvite } from "@/app/api/invite/[token]/route";
import { packName } from "@/lib/pack-name";
import { canonicalUrl } from "@/lib/public-pages";

/**
 * `/invite/[token]` is a client component, so its metadata lives here.
 *
 * An invite link is pasted into a group chat far more often than it is typed,
 * and the preview is what the classmate decides on. It used to be the same
 * "Study group invite" for every pack, and robots.txt disallowed `/invite/`
 * outright — which Facebook, X, KakaoTalk and Discord all honour, so most
 * previews never rendered at all. Now the crawler may fetch the page, and the
 * head names the pack and its card count the way a share link's does (see
 * app/share/[share_id]/page.tsx).
 *
 * The invite is read by calling the API route's own GET, not a second copy of
 * its checks. That handler is where a token is validated — the length cap, the
 * expiry, and that the invite was minted by the pack's owner rather than forged
 * for a pack id somebody picked — and a preview that skipped one of them would
 * announce a stranger's pack title to anyone holding a forged token. Called
 * with no Authorization header, it answers exactly what an anonymous visitor
 * would get.
 *
 * Which is now more than it was: the route sends a three-card sample too, so
 * the page can show a classmate what they are being asked to join. The head
 * does not, and `body` below is the whole of why — it names the two fields it
 * reads and nothing here takes `previewCards` off it. An unfurl is rendered by
 * Facebook, X, KakaoTalk and Discord out of a description they cache, quote and
 * forward, and a card that landed in one would still be travelling after the
 * invite it came from expired. The sample belongs on the page, where the reader
 * is the person the link was sent to. The head stays a title and a count.
 *
 * `noindex` because this is a door to someone's private pack, not a search
 * landing page. `follow: true` because a page a crawler may fetch but not index
 * should still let it walk back out — tests/crawl-contract.test.ts holds that.
 */
const ROBOTS = { index: false, follow: true } as const;

/** Every answer that isn't a live invite gets the neutral head, never a guess. */
const GENERIC: Metadata = {
  title: "Study group invite",
  description: "You’ve been invited to join a study group on Stydra.",
  robots: ROBOTS,
};

export async function generateMetadata({
  params,
}: {
  params: Promise<{ token: string }>;
}): Promise<Metadata> {
  const { token } = await params;
  let body: { title?: unknown; cardCount?: unknown } | null = null;
  try {
    const res = await readInvite(new Request("https://stydra.invalid/api/invite"), {
      params: Promise.resolve({ token }),
    });
    if (res.ok) body = await res.json();
  } catch (err) {
    // A preview is never worth a failed page. The route logs its own failures;
    // this only catches one that escaped it.
    console.error("[invite-meta] couldn't read the invite:", err instanceof Error ? err.message : err);
  }
  if (!body || typeof body.cardCount !== "number") return GENERIC;

  // The root layout appends " · Stydra", so these titles must not say it again.
  const name = packName(body.title);
  const count = body.cardCount;
  const title = `Join “${name}” — ${count} flashcard${count === 1 ? "" : "s"}`;
  const description = `You’ve been invited to study “${name}” together on Stydra. Free to join.`;
  // This page's own address, as the canonical and as `og:url`, the way the
  // share page states its own (tests/og-url.test.ts holds the pairing). It
  // repeats nothing the preview's fetcher didn't already have: it is the link
  // that was pasted. Encoded because Next hands `token` back decoded.
  const path = `/invite/${encodeURIComponent(token)}`;
  return {
    title,
    description,
    robots: ROBOTS,
    alternates: { canonical: path },
    openGraph: { title, description, url: canonicalUrl(path), siteName: "Stydra" },
    twitter: { card: "summary", title, description },
  };
}

export default function InviteLayout({ children }: { children: React.ReactNode }) {
  return children;
}
