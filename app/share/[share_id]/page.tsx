import type { Metadata } from "next";
import { createClient } from "@supabase/supabase-js";
import SharePackView from "./SharePackView";

/**
 * Server wrapper for a shared study pack.
 *
 * The interactive view is a client component (SharePackView), but this server
 * component adds per-pack `generateMetadata` so a pasted share link renders a
 * rich preview (title, flashcard count, OG image) in iMessage / Discord /
 * Twitter / WhatsApp. That preview is what turns a share into a click — the
 * core free, product-led acquisition loop (students share with classmates who
 * need exactly this material). The OG image is generated in opengraph-image.tsx.
 */

export async function generateMetadata({
  params,
}: {
  params: Promise<{ share_id: string }>;
}): Promise<Metadata> {
  const { share_id } = await params;
  // Packs are owner-only under RLS, so the anon key can't see them — read with
  // the service role (server-only; this never reaches the client).
  const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
  // The root layout appends " · Stydra", so these titles must not say it again.
  if (!serviceKey) {
    return {
      title: "Shared study pack",
      description: "Study shared flashcards free on Stydra.",
      alternates: { canonical: `/share/${share_id}` },
    };
  }
  const supabase = createClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    serviceKey,
    { auth: { persistSession: false, autoRefreshToken: false } }
  );
  const { data } = await supabase
    .from("packs")
    .select("title, flashcards")
    .eq("share_id", share_id)
    .single();

  // A dead link still gets its own preview rather than inheriting the site-wide
  // one — someone pasted this into a group chat, and "make your own" is a better
  // thing for their classmates to see than the generic homepage pitch.
  if (!data) {
    const gone = "This study pack isn't available";
    const pitch = "The link may have expired. Make your own study pack on Stydra — free, no card.";
    return {
      title: gone,
      description: pitch,
      alternates: { canonical: `/share/${share_id}` },
      openGraph: { title: gone, description: pitch, siteName: "Stydra" },
      twitter: { card: "summary_large_image", title: gone, description: pitch },
    };
  }

  const count = Array.isArray(data.flashcards) ? data.flashcards.length : 0;
  const title = `${data.title} — ${count} flashcard${count === 1 ? "" : "s"}`;
  const description = `Study "${data.title}" free on Stydra: flashcards, quiz and spaced repetition. Turn your own notes, PDFs or lectures into a study pack in seconds.`;

  return {
    title,
    description,
    alternates: { canonical: `/share/${share_id}` },
    openGraph: { title, description, type: "article", siteName: "Stydra" },
    twitter: { card: "summary_large_image", title, description },
  };
}

export default async function Page({
  params,
}: {
  params: Promise<{ share_id: string }>;
}) {
  const { share_id } = await params;
  return <SharePackView share_id={share_id} />;
}
