// Static fallback shown by the service worker when a navigation fetch rejects.
// A server component whose HTML is the whole page in English: it has to read
// with no script at all, because it is on screen for the reason scripts fail.
//
// It used to say it was English-only because a dictionary is a chunk fetched
// over the network, "which is exactly what isn't available here". The network
// is not; the chunk is. This page is drawn inside the root layout, the worker
// serves build files from its cache, and a reader who has opened the app in
// Korean has the Korean dictionary there — the tab bar around this page was
// already Korean. components/OfflineRetry.tsx swaps the two lines for the
// reader's once the provider holds them, and leaves the English when it does
// not. The guarantee that the page renders at all is unchanged: nothing below
// waits for it.
// No value as a search result either — it only renders after a navigation
// request fails before producing a response.
import { OfflineCopy, OfflineRetryLabel } from "@/components/OfflineRetry";
import { reloadWhenOnlineScript } from "@/lib/offline-reload";
import { failureMeta } from "@/lib/public-pages";

// A title and nothing else is how this page came to carry the homepage's
// description and the homepage's preview card — see `failureMeta`. `robots`
// stays spelled out here rather than in the helper: tests/crawl-contract.test.ts
// reads `index: false` out of the route's own text, and finding it where it
// finds every other one is the point of that guard.
export const metadata = {
  ...failureMeta({
    title: "Page unavailable",
    description:
      "Stydra couldn’t reach the network for this page. Check your connection and try again — work that finished saving is still on the server.",
  }),
  robots: { index: false, follow: false },
};

export default function OfflinePage() {
  return (
    <main id="main" tabIndex={-1}
      className="min-h-screen flex flex-col items-center justify-center px-6 text-center"
      style={{ background: "var(--bg)", color: "var(--text)" }}
      data-offline-fallback=""
    >
      {/* When the connection returns, ask again without waiting for a press:
          one reload, of the address in the bar. Inline, so it needs nothing
          but this document — see lib/offline-reload.ts. */}
      <script dangerouslySetInnerHTML={{ __html: reloadWhenOnlineScript() }} />
      <OfflineCopy>
        <h1 className="font-display text-3xl sm:text-4xl font-bold" style={{ color: "var(--text)" }}>
          Stydra couldn&rsquo;t load this page.
        </h1>
        <p className="mt-3 max-w-[var(--measure)] text-base leading-relaxed" style={{ color: "var(--prose)" }}>
          We couldn&rsquo;t reach Stydra. Check your connection and try again. Work that finished
          saving is still on the server.
        </p>
      </OfflineCopy>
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
        className="btn-glow inline-flex min-h-11 items-center justify-center px-5 py-2.5 text-sm mt-8"
      >
        <OfflineRetryLabel>Try again</OfflineRetryLabel>
      </a>
    </main>
  );
}
