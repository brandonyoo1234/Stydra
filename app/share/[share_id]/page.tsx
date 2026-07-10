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
  if (!serviceKey) {
    return {
      title: "Shared study pack — Stydra",
      description: "Study shared flashcards free on Stydra.",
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

  if (!data) {
    return {
      title: "Shared study pack — Stydra",
      description: "This study pack isn't available. Make your own on Stydra — free.",
    };
  }

  const count = Array.isArray(data.flashcards) ? data.flashcards.length : 0;
  const title = `${data.title} — ${count} flashcard${count === 1 ? "" : "s"}`;
  const description = `Study "${data.title}" free on Stydra: flashcards, quiz and spaced repetition. Turn your own notes, PDFs or lectures into a study pack in seconds.`;

  return {
    title,
    description,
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
