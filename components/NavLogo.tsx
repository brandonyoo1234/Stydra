"use client";

import Image from "next/image";
import { useTheme } from "@/app/theme-provider";
import { THEMES } from "@/lib/themes";

export function NavLogo({ size = 36 }: { size?: number }) {
  const { theme } = useTheme();
  return (
    <Image
      src={`/${THEMES[theme].logo}`}
      alt="Stydra"
      width={size}
      height={size}
      className="rounded-md"
    />
  );
}
