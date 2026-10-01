import { readInvite } from "@/lib/invite-read";
import InviteView from "./InviteView";
import { type InviteInitial } from "./first-paint";

/**
 * The invitation, read on the server and sent as HTML.
 *
 * This file used to open with a client directive, and the document a
 * classmate's phone received was a spinner. The pack's name and its first three
 * cards — the only evidence on this screen that is not our own say-so — waited
 * on the framework, the auth SDK and a request back to `/api/invite/…`, which
 * on the connection a group-chat link is opened on was most of ten seconds. A
 * stranger who has just heard of this app does not give a blank page that long.
 *
 * So it is split the way `/share/[share_id]` is: this server component reads
 * the invite (lib/invite-read.ts — the route's own checks, asked anonymously,
 * so the HTML holds exactly what the endpoint already tells any link holder)
 * and `InviteView` draws it, on the server for the first paint and in the
 * browser from then on. Head and page share the one read through React's
 * `cache`; see ./layout.tsx.
 *
 * Rendered per request, and said so rather than left to follow from the route
 * being a dynamic segment with no `generateStaticParams`. An invitation is an
 * answer about a token at a moment: it expires, it can be revoked, and the same
 * address that was "not found" a minute ago may be live now. A cached "valid"
 * would keep showing a stranger the cards after the owner pulled the link, and
 * a cached "expired" would turn away a classmate holding a good one. Next
 * answers a `force-dynamic` page with `Cache-Control: no-store`, so nothing in
 * front of the server keeps one either
 * (node_modules/next/dist/docs/01-app/02-guides/caching-without-cache-components.md).
 *
 * A dead link is still a 200 with the screen that says which kind of dead,
 * where `/share` answers 404. Deliberately: "Invite expired" and its way home
 * are this page's content, and `notFound()` would replace them with the site's
 * generic not-found for the one reader who most needs to be told to ask for a
 * new link. The page is `noindex` either way.
 */
export const dynamic = "force-dynamic";

/**
 * Keyed on the token, so a second link is a second screen.
 *
 * Every piece of state the view holds is about one invitation — the pack it
 * names, the error the load settled on, whether this reader already joined.
 * React reuses a component across a route change when the element type is the
 * same, so without the key a client transition from one invite link to another
 * would keep the previous invitation's state under the next one's title.
 * `/pack/[id]` and `/quiz/[id]` are keyed for the same reason. See
 * tests/route-state-reset.test.ts.
 */
export default async function InvitePage({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  const read = await readInvite(token);
  // Narrowed to what the view is allowed to start from, field by field: the
  // title, the count and the sample for a live link, the verdict's status for
  // a dead one, and nothing at all when we could not find out.
  const initial: InviteInitial =
    read.status === "ok"
      ? { status: "ok", title: read.title, cardCount: read.cardCount, previewCards: read.previewCards }
      : read.status === "refused"
        ? { status: "refused", httpStatus: read.httpStatus }
        : { status: "unavailable" };
  return <InviteView key={token} token={token} initial={initial} />;
}
