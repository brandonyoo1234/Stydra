import { createClient } from "@supabase/supabase-js";
import { verifyUnsubToken } from "@/lib/reminders";

/**
 * One-click unsubscribe from reminder emails (link in every email footer).
 * Sets profiles.reminders_enabled = false for the signed user id in the token.
 */

export const dynamic = "force-dynamic";

function page(title: string, body: string): Response {
  return new Response(
    `<!doctype html><html><head><meta name="viewport" content="width=device-width,initial-scale=1"><title>${title}</title></head>
    <body style="margin:0;background:#0a0a0a;color:#fff;font-family:-apple-system,Segoe UI,Roboto,sans-serif;display:flex;min-height:100vh;align-items:center;justify-content:center">
      <div style="text-align:center;padding:24px;max-width:360px">
        <div style="font-size:20px;font-weight:700;margin-bottom:8px">${title}</div>
        <div style="color:#a1a1aa;font-size:15px;line-height:1.5">${body}</div>
        <a href="https://stydra.xyz" style="display:inline-block;margin-top:20px;color:#10B981;text-decoration:none;font-weight:600">Back to Stydra →</a>
      </div>
    </body></html>`,
    { headers: { "content-type": "text/html; charset=utf-8" } }
  );
}

export async function GET(req: Request) {
  const token = new URL(req.url).searchParams.get("token") || "";
  const userId = verifyUnsubToken(token);
  if (!userId) return page("Invalid link", "This unsubscribe link is invalid or expired.");

  const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!serviceKey) return page("Unavailable", "Reminders aren't configured right now.");

  const admin = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, serviceKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
  const { error } = await admin.from("profiles").update({ reminders_enabled: false }).eq("user_id", userId);
  if (error) return page("Something went wrong", "Couldn't update your preferences. Try again later.");

  return page("Reminders off", "You won't get study reminder emails anymore.");
}
