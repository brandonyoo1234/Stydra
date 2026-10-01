/**
 * The next review as a calendar file, for the phones whose diary is Apple's.
 *
 * `GET /api/calendar?date=2026-10-04&hour=18&title=review&path=/pack/12?study=1&lang=en`
 * answers `text/calendar`: one fifteen-minute event with an alarm at its start.
 * lib/calendar-ics.ts writes the file and says what the query may hold;
 * `calendarFileHref` in lib/calendar-link.ts is the only thing that builds the
 * link.
 *
 * No credential, and none to have. The handler reads the query string and
 * nothing else — no cookie, no header, no database, no environment — and every
 * value in the answer is either ours or one of five checked parameters, none of
 * which is free text. A stranger can make it print a review reminder for a page
 * on this site, in one of ten languages, which is what the link is for.
 * tests/route-auth.test.ts holds the file to that.
 */
import { CALENDAR_FILENAME, calendarFile } from "@/lib/calendar-ics";

export async function GET(request: Request): Promise<Response> {
  const body = calendarFile(new URL(request.url).searchParams);
  if (body === null) {
    // A request that fails was not written by one of our links, so nobody is
    // on a screen reading this; the code is the app's ordinary one all the same.
    return Response.json(
      { error: "Not a calendar link this app wrote.", code: "bad_request" },
      { status: 400, headers: { "Cache-Control": "no-store" } },
    );
  }
  return new Response(body, {
    status: 200,
    headers: {
      "Content-Type": "text/calendar; charset=utf-8",
      // inline, so Safari on iOS opens its own "Add to Calendar" sheet over the
      // page instead of filing a download; the name is for browsers that save.
      "Content-Disposition": `inline; filename="${CALENDAR_FILENAME}"`,
      // The same URL is the same bytes for anyone, so anyone may hold it.
      "Cache-Control": "public, max-age=3600",
      "X-Content-Type-Options": "nosniff",
    },
  });
}
