import { createClient } from "@supabase/supabase-js";

const supabase = createClient(
  process.env.NEXT_PUBLIC_SUPABASE_URL!,
  process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY!
);

export async function logStudySession(userId: string) {
  const today = new Date().toISOString().split("T")[0];

  // Check if already logged today
  const { data: existing } = await supabase
    .from("study_sessions")
    .select("*")
    .eq("user_id", userId)
    .eq("studied_at", today)
    .single();

  if (!existing) {
    await supabase.from("study_sessions").insert({
      user_id: userId,
      studied_at: today,
    });
  }
}

export async function getStreak(userId: string): Promise<number> {
  const { data } = await supabase
    .from("study_sessions")
    .select("studied_at")
    .eq("user_id", userId)
    .order("studied_at", { ascending: false });

  if (!data || data.length === 0) return 0;

  let streak = 0;
  const today = new Date();

  for (let i = 0; i < data.length; i++) {
    const sessionDate = new Date(data[i].studied_at);
    const expectedDate = new Date(today);
    expectedDate.setDate(today.getDate() - i);

    const sessionStr = sessionDate.toISOString().split("T")[0];
    const expectedStr = expectedDate.toISOString().split("T")[0];

    if (sessionStr === expectedStr) {
      streak++;
    } else {
      break;
    }
  }

  return streak;
}