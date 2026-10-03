import { tabFace } from "@/lib/upload-box-reach";

/**
 * What one of /upload's three tabs says: the emoji over the words below `sm`,
 * and from `sm` up the same single line it always was.
 *
 * Below `sm` the tab row is a three-segment control (see the row in
 * app/upload/page.tsx), one row at 320px in every locale, so each segment is a
 * third of 288px and its words may wrap there.
 *
 * Two spans, one shown at each width, rather than one pair of spans restyled:
 * the label split in two and drawn inline is not the label — the text after
 * the emoji lands a fraction of a pixel off — and from `sm` up this tab is
 * to look exactly as it did. `display: none` keeps the hidden one out of the
 * accessible name. Below `sm`, where the emoji is an element of its own, it is
 * `aria-hidden` like every emoji this app draws (tests/decorative-emoji.test.ts)
 * and the tab is named by its words.
 *
 * The segment is a grid, not a flex column: the touch floor in globals.css
 * centres a flex button's items across its axis, which in a column pulls them
 * in from the sides (tests/tap-target.test.ts). A one-column grid stacks the
 * two lines full width, and `content-center` puts them in the middle of a
 * segment the row has stretched to its tallest neighbour.
 */
export function UploadTabLabel({ label }: { label: string }) {
  const { icon, text } = tabFace(label);
  if (!icon) return <>{text}</>;
  return (
    <>
      <span className="max-sm:hidden">{label}</span>
      <span className="hidden max-sm:contents">
        <span aria-hidden="true" className="block text-base">{icon}</span>
        <span className="block">{text}</span>
      </span>
    </>
  );
}
