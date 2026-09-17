"use client";

import Image from "next/image";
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
  // app/loading-wrapper.tsx:72 uses it. Not here: that hands the file to the
  // browser raw, and these are 80-142KB PNGs drawn at 36px. The splash is
  // behind a full-screen cover on pages the student has already signed in to;
  // this sits in the nav of `/` and `/try`, where the traffic we pay for lands.
  const { theme, ready } = useTheme();

  if (!ready) {
    return <span className="inline-block shrink-0 rounded-md" style={{ width: size, height: size }} aria-hidden />;
  }

  return (
    <Image
      src={`/${THEMES[theme].logo}`}
      alt="Stydra"
      width={size}
      height={size}
      // Above the fold on the pages the adverts buy, and it only mounts after
      // `ready` — lazy loading added a second wait on top of that one.
      loading={eager ? "eager" : undefined}
      className="shrink-0 rounded-md"
    />
  );
}
