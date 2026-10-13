// The mark is drawn from CSS: a box of `size` px whose background is
// `var(--logo)`. app/globals.css names one 224 px WebP per `[data-theme]`
// (6-9 KB, the same files as lib/themes.ts `logo224`, and the same variable
// the splash in app/loading-wrapper.tsx draws), and the script in the head of
// app/layout.tsx settles `data-theme` before the first paint. So the box is in
// the server's HTML, the browser asks for the right theme's file as soon as it
// has the stylesheet, and the mark is in the first paint.
//
// It used to be an <img> that waited for the theme provider's `ready`, because
// before `ready` the provider's `theme` is the default whatever the student
// picked, and a returning Ocean or Ember student was served the forest-green
// mark and then a swap. Waiting cured the swap and cost the first paint: the
// HTML carried an empty box, nothing named the file until React had hydrated,
// and on a cheap phone the nav had a hole where the brand goes for the first
// two to three seconds of every page an advert buys. CSS has neither problem.
// It reads no React state, so there is nothing to wait for and no wrong theme
// to draw first, and the server and the browser render the same element.
// Picking a theme changes `data-theme`, and the mark follows it.
//
// The objection that kept CSS out was that a background has no alt text, and
// this is the one place the nav says the product's name to a screen reader.
// `role="img"` with `aria-label` is that name: the box is announced as the
// image "Stydra", exactly as the splash's is.
//
// `printColorAdjust` is for paper: a browser leaves backgrounds off a printed
// page unless told otherwise, and the Terms and a pack are things people print.
//
// Still never next/image and never the 80-142 KB PNG:
// tests/first-load-budget.test.ts holds both. `eager` is accepted and unused.
// It chose the <img>'s `loading`, and a background has none; the callers that
// pass it are pinned by other tests and none of them needs to change.
export function NavLogo({ size = 36 }: { size?: number; eager?: boolean }) {
  return (
    <span
      role="img"
      aria-label="Stydra"
      className="inline-block shrink-0 rounded-md"
      style={{
        width: size,
        height: size,
        backgroundImage: "var(--logo)",
        backgroundSize: "cover",
        backgroundPosition: "center",
        backgroundRepeat: "no-repeat",
        printColorAdjust: "exact",
      }}
    />
  );
}
