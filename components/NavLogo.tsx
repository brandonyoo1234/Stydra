"use client";

import { useTheme } from "@/app/theme-provider";
import { THEMES } from "@/lib/themes";

export function NavLogo({ size = 36, eager = false }: { size?: number; eager?: boolean }) {
  // `ready`, not just `theme` — this is one of the things app/theme-provider.tsx
  // means by "anything drawn from `theme` that would name, mark or tick a theme
  // has to wait for this". The logo is five different pictures, so it names a
  // theme as plainly as the picker's tick does, and before `ready` the value
  // here is DEFAULT_THEME whatever the student picked: a returning Ocean or
  // Ember student was served the forest-green mark, which then swapped to
  // theirs the instant React caught up. ThemePicker.tsx:31 guards the identical
  // hazard one component away.
  //
  // Waiting costs less than swapping rather than more. The swap is two fetches,
  // one of them of a picture we knew was wrong before we asked for it; waiting
  // is one, and the box below holds its place so nothing moves when it lands.
  //
  // The cheap-looking fix is CSS — `var(--logo)` is already per-theme and the
  // pre-hydration script settles `data-theme` before first paint, which is why
  // app/loading-wrapper.tsx:72 uses it. Not here: a background has no alt
  // text, and this is the one place the nav says the product's name to a
  // screen reader.
  //
  // A plain <img> of the 224 px WebP (lib/themes.ts `logo224`, 6-9 KB, the
  // same file the splash draws), not next/image. This was the only next/image
  // in the app, and it put the image component (about 5 kB over the wire) in
  // the first scripts of every route, to ask /_next/image to shrink an
  // 80-142 KB PNG for a box of 26 to 56 px. 224 px covers the largest of
  // those on a 4x screen, and comes straight from the CDN.
  const { theme, ready } = useTheme();

  if (!ready) {
    return <span className="inline-block shrink-0 rounded-md" style={{ width: size, height: size }} aria-hidden />;
  }

  return (
    // eslint-disable-next-line @next/next/no-img-element -- a 6-9 KB WebP already at the size it is drawn; next/image cost every route about 5 kB of script to resize it
    <img
      src={`/${THEMES[theme].logo224}`}
      alt="Stydra"
      width={size}
      height={size}
      // Above the fold on the pages the adverts buy, and it only mounts after
      // `ready` — lazy loading added a second wait on top of that one.
      loading={eager ? "eager" : "lazy"}
      decoding="async"
      className="shrink-0 rounded-md"
    />
  );
}
