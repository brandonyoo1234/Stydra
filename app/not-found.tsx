import Link from "next/link";

// Server component — uses CSS variables directly so it follows the active theme.
export default function NotFound() {
  return (
    <div
      className="min-h-screen flex flex-col items-center justify-center px-6 text-center"
      style={{ background: "var(--bg)", color: "var(--text)" }}
    >
      <p
        className="font-display font-bold leading-none select-none"
        style={{
          fontSize: "clamp(6rem, 20vw, 11rem)",
          color: "transparent",
          WebkitTextStroke: "1.5px color-mix(in srgb, var(--primary) 55%, transparent)",
        }}
      >
        404
      </p>
      <h1 className="font-display text-2xl sm:text-3xl font-bold mt-2" style={{ color: "var(--text)" }}>
        This page didn&rsquo;t stick.
      </h1>
      <p className="mt-3 max-w-sm text-sm leading-relaxed" style={{ color: "var(--muted)" }}>
        The page you&rsquo;re looking for doesn&rsquo;t exist or has moved. Your packs are safe — head back and
        keep studying.
      </p>
      <div className="mt-8 flex flex-wrap items-center justify-center gap-3">
        <Link
          href="/"
          className="btn-glow rounded-full px-6 py-3 text-sm"
          style={{ background: "var(--primary)", color: "var(--primary-dark)", fontWeight: 600 }}
        >
          Back to home
        </Link>
        <Link
          href="/dashboard"
          className="btn-ghost rounded-full px-6 py-3 text-sm font-medium"
          style={{ border: "1px solid var(--border)", color: "var(--accent)" }}
        >
          My packs
        </Link>
      </div>
    </div>
  );
}
