import { createClient } from "@supabase/supabase-js";
import { localDateKey } from "@/lib/dates";

const supabase = createClient(
  process.env.NEXT_PUBLIC_SUPABASE_URL!,
  process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY!
);

export async function logStudySession(userId: string) {
  const today = localDateKey();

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
    // studied_at is stored as a plain YYYY-MM-DD string — compare it directly
    // (round-tripping through Date would reinterpret it as UTC midnight)
    const sessionStr = String(data[i].studied_at).slice(0, 10);
    const expectedDate = new Date(today);
    expectedDate.setDate(today.getDate() - i);
    const expectedStr = localDateKey(expectedDate);

    if (sessionStr === expectedStr) {
      streak++;
    } else {
      break;
    }
  }

  return streak;
}