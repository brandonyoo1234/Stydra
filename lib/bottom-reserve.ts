/**
 * The room held clear at the foot of the page, and who is holding it.
 *
 * Two transient bars are fixed to the bottom of this app — the consent
 * question in components/ConsentStrip.tsx and the install offer in
 * components/InstallPrompt.tsx — and both are `position: fixed` for the same
 * reason: neither may reflow the page when it appears, because the ad spend is
 * on getting a stranger to the end of /try and a bar that shoves the layout
 * pushes the paste box under the fold at the one moment that matters.
 *
 * Fixed with nothing reserved under it is a bar that sits *on top of* whatever
 * is at the bottom of a short page. Measured on a 375x600 webview, the consent
 * strip covered the whole of /upgrade's Get Pro button; the install banner,
 * with no reserve at all, covered the same button on the same screen and had
 * an animation on it. The answer for both is padding at the end of the
 * document: nothing on screen jumps, and every control can be scrolled clear
 * of the bar instead of being trapped beneath it.
 *
 * Which is why this module exists rather than each bar writing
 * `document.body.style.paddingBottom` itself. There is one such property and
 * two claimants, so the second to mount overwrites the first's reserve and the
 * first to unmount clears the second's — and both bars can be on screen at
 * once, which components/ConsentStrip.tsx already assumes when it puts itself
 * above the install banner. Named claims, and the property is this module's
 * alone.
 *
 * The claims are added rather than maxed. Where the bars overlap — which is
 * where they sit today, both anchored to the same corner — a sum reserves more
 * room than the two of them occupy, and where a later bar stacks on top of
 * another a max would reserve less. Over-reserving is some dead scroll below
 * the last control; under-reserving is the control itself, unreachable. A
 * reserve is a floor, so it errs upward.
 */

/** Pixels currently held, by claimant. */
const held = new Map<string, number>();

function apply(): void {
  if (typeof document === "undefined") return;
  let total = 0;
  for (const px of held.values()) total += px;
  // Emptied rather than set to 0px, so a page with nothing to reserve carries
  // no inline style at all and the stylesheet is left to say what it says.
  document.body.style.paddingBottom = total > 0 ? `${total}px` : "";
}

/**
 * Hold room under `el` for as long as it is on screen. Returns the release.
 *
 * Measured rather than hard-coded, because the height is the sentence's: one
 * row of text on a wide screen, two or three at 375px, and German and French
 * run a line longer than English on both. A number written at the call site
 * would be right for one locale at one width.
 *
 * The ResizeObserver is guarded rather than assumed: it landed in Safari 13.1,
 * and this app's ad traffic arrives inside Instagram's webview on whatever
 * phone somebody still has. There the bar is measured once and stays clear of
 * the buttons — it just does not re-measure itself when the phone is rotated,
 * which is a great deal better than an exception thrown out of an effect in
 * the root layout taking the whole page with it.
 */
export function holdBottomReserve(name: string, el: HTMLElement): () => void {
  const measure = () => {
    const px = Math.max(0, Math.round(el.offsetHeight));
    if (held.get(name) === px) return;
    held.set(name, px);
    apply();
  };
  const release = () => {
    if (!held.delete(name)) return;
    apply();
  };

  measure();
  if (typeof ResizeObserver !== "function") return release;

  const observer = new ResizeObserver(measure);
  observer.observe(el);
  return () => {
    observer.disconnect();
    release();
  };
}

/**
 * Pixels held right now, all claims together — for a bar that rides the foot
 * of the page (components/StartStudyingBar.tsx) and has to sit above the fixed
 * ones rather than under them. Read here rather than off the body's style, so
 * this module stays the one place the property is spoken for.
 */
export function bottomReserved(): number {
  let total = 0;
  for (const px of held.values()) total += px;
  return total;
}
