// Static fallback shown by the service worker when a navigation fetch rejects.
// Deliberately English-only and deliberately a server component: locale
// dictionaries load as separate chunks over the network, which is exactly what
// isn't available here. Translating this page would show English anyway, minus
// the guarantee that it renders at all.
// No value as a search result either — it only renders after a navigation
// request fails before producing a response.
import { failureMeta } from "@/lib/public-pages";
import { Icon } from "@/components/Icon";

// A title and nothing else is how this page came to carry the homepage's
// description and the homepage's preview card — see `failureMeta`. `robots`
// stays spelled out here rather than in the helper: tests/crawl-contract.test.ts
// reads `index: false` out of the route's own text, and finding it where it
// finds every other one is the point of that guard.
export const metadata = {
  ...failureMeta({
    title: "Page unavailable",
    description:
      "Stydra couldn't reach the network for this page. Check your connection and try again — work that finished saving is still on the server.",
  }),
  robots: { index: false, follow: false },
};

export default function OfflinePage() {
  return (
    <main id="main" tabIndex={-1}
      className="min-h-screen flex flex-col items-center justify-center px-6 text-center"
      style={{ background: "var(--bg)", color: "var(--text)" }}
    >
      <div
        className="h-14 w-14 rounded-2xl flex items-center justify-center mb-6 text-2xl"
        style={{ background: "color-mix(in srgb, var(--primary) 10%, transparent)", border: "1px solid var(--border)" }}
        aria-hidden
      >
        <Icon name="offline" size={36} weight={1.4} />
      </div>
      <h1 className="font-display text-2xl sm:text-3xl font-bold" style={{ color: "var(--text)" }}>
        Stydra couldn&rsquo;t load this page.
      </h1>
      <p className="mt-3 max-w-sm text-sm leading-relaxed" style={{ color: "var(--muted)" }}>
        We couldn&rsquo;t reach Stydra. Check your connection and try again. Work that finished
        saving is still on the server.
      </p>
      {/* One cached body answers every failed navigation, so any path written
          into it names the wrong page for all but one of them. The worker
          answers the request it could not fetch with this document rather than
          redirecting to /offline, which means the address in the bar is still
          the page the student asked for — /pack/42, /review, whatever it was —
          and that address is the only place it still exists. An empty href is
          resolved by the browser at click time against that address, so this
          re-requests the page that failed, query string and all.

          It used to be `/`. That is not a retry of anything the student asked
          for: on a network that is still down it re-serves this same page under
          a new address, so the button offering to go back to their pack was the
          thing that threw the pack's address away.

          Not `#` either: a fragment is a scroll, and a control that says "try
          again" has to issue a request. */}
      <a
        href=""
        className="btn-glow rounded-full px-6 py-3 text-sm mt-8"
        style={{ background: "var(--primary)", color: "var(--primary-dark)", fontWeight: 600 }}
      >
        Try again
      </a>
    </main>
  );
}
