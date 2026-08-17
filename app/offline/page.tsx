// Static fallback shown by the service worker when a navigation fetch rejects.
// Deliberately English-only and deliberately a server component: locale
// dictionaries load as separate chunks over the network, which is exactly what
// isn't available here. Translating this page would show English anyway, minus
// the guarantee that it renders at all.
// No value as a search result either — it only renders after a navigation
// request fails before producing a response.
export const metadata = { title: "Page unavailable", robots: { index: false, follow: false } };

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
        📡
      </div>
      <h1 className="font-display text-2xl sm:text-3xl font-bold" style={{ color: "var(--text)" }}>
        Stydra couldn&rsquo;t load this page.
      </h1>
      <p className="mt-3 max-w-sm text-sm leading-relaxed" style={{ color: "var(--muted)" }}>
        We couldn&rsquo;t reach Stydra. Check your connection and try again. Work that finished
        saving is still on the server.
      </p>
      {/* eslint-disable-next-line @next/next/no-html-link-for-pages -- hard reload is intended: the SW served this because navigation failed. */}
      <a
        href="/"
        className="btn-glow rounded-full px-6 py-3 text-sm mt-8"
        style={{ background: "var(--primary)", color: "var(--primary-dark)", fontWeight: 600 }}
      >
        Try again
      </a>
    </main>
  );
}
