"use client";

/**
 * Last-resort boundary: catches errors thrown by the ROOT LAYOUT itself, which
 * `app/error.tsx` cannot see (error.js does not wrap the layout in its own
 * segment). When active this file REPLACES the root layout, so it has to supply
 * its own <html>/<body> — and it cannot assume globals.css, the fonts, or the
 * theme variables ever loaded, since a failure in any of those is one of the
 * reasons we'd be here.
 *
 * Therefore: no imports beyond React, no CSS classes, no i18n, no theme vars.
 * Every colour is a literal matching the default (forest) theme — deliberately
 * a copy and not an import of lib/themes, because a module that fails to
 * evaluate is one of the reasons we'd be rendering this. The copy is checked
 * against the real palette in tests/theme-contrast.test.ts, which is how the
 * body text here was found still carrying the pre-contrast-fix --muted.
 * This page's only job is to never be blank.
 */

import { useEffect } from "react";

export default function GlobalError({
  error,
  unstable_retry,
}: {
  error: Error & { digest?: string };
  unstable_retry: () => void;
}) {
  useEffect(() => {
    console.error("[stydra] global error", { digest: error.digest, message: error.message });
  }, [error]);

  return (
    <html lang="en">
      <body
        style={{
          margin: 0,
          minHeight: "100vh",
          display: "flex",
          flexDirection: "column",
          alignItems: "center",
          justifyContent: "center",
          padding: "0 1.5rem",
          textAlign: "center",
          background: "#0A1510",
          color: "#F0FDF4",
          fontFamily:
            "ui-sans-serif, system-ui, -apple-system, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif",
        }}
      >
        <title>Something went wrong — Stydra</title>

        <div
          style={{
            height: "3.5rem",
            width: "3.5rem",
            borderRadius: "1rem",
            display: "flex",
            alignItems: "center",
            justifyContent: "center",
            marginBottom: "1.5rem",
            fontSize: "1.5rem",
            background: "rgba(16, 185, 129, 0.1)",
            border: "1px solid #1E3028",
          }}
          aria-hidden
        >
          ⚠️
        </div>

        <h1 style={{ fontSize: "1.75rem", fontWeight: 700, margin: 0 }}>Something went wrong.</h1>
        <p
          style={{
            marginTop: "0.75rem",
            maxWidth: "24rem",
            fontSize: "0.875rem",
            lineHeight: 1.6,
            color: "#629F7A",
          }}
        >
          Stydra hit an unexpected error while loading. Your packs and progress are saved on the
          server — nothing was lost.
        </p>

        <div
          style={{
            marginTop: "2rem",
            display: "flex",
            flexWrap: "wrap",
            gap: "0.75rem",
            justifyContent: "center",
          }}
        >
          <button
            onClick={() => unstable_retry()}
            style={{
              borderRadius: "9999px",
              padding: "0.75rem 1.5rem",
              fontSize: "0.875rem",
              fontWeight: 600,
              background: "#10B981",
              color: "#0A1510",
              border: "none",
              cursor: "pointer",
            }}
          >
            Try again
          </button>
          {/* eslint-disable-next-line @next/next/no-html-link-for-pages -- a hard navigation is deliberate here: it rebuilds the app shell the error came from. */}
          <a
            href="/"
            style={{
              borderRadius: "9999px",
              padding: "0.75rem 1.5rem",
              fontSize: "0.875rem",
              fontWeight: 500,
              border: "1px solid #1E3028",
              color: "#10B981",
              textDecoration: "none",
            }}
          >
            Back to home
          </a>
        </div>

        {error.digest && (
          <p
            style={{
              marginTop: "2rem",
              fontSize: "11px",
              fontFamily: "ui-monospace, SFMono-Regular, Menlo, monospace",
              // No opacity. This screen is what a student sees when the root
              // layout itself throws, the digest is the only handle support has
              // to find it in the logs, and they have to read 11px of it off
              // the screen to quote it. Faded it sat at 3.6:1.
              color: "#629F7A",
            }}
          >
            Reference: {error.digest}
          </p>
        )}
      </body>
    </html>
  );
}
