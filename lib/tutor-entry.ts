/**
 * Opening the typed tutor from a button on the page, at whichever of its two
 * shapes the window is showing.
 *
 * The tutor is one conversation drawn twice (app/ai-tutor-chrome.tsx): a sheet
 * under Tailwind's `md`, a rail on the right edge from there up. The window
 * event `open-ai-tutor` is the sheet's: the shell (app/loading-wrapper.tsx)
 * answers it by expanding the rail and opening the sheet, and the sheet is
 * `md:hidden`. So on a phone a button that sends the event opens the tutor,
 * and in a desktop window it does nothing anybody can see — the rail is
 * usually open already, the sheet that "opened" has no box, and the focus the
 * sheet asks for 300 ms later lands on an input inside `display: none`. It
 * also leaves the sheet's state open, so the next Escape anywhere on the page
 * closes a sheet nobody saw and pulls focus back to the button.
 *
 * A pack's "Study with Tutor" is such a button wherever the browser has no
 * speech recognition, and desktop Firefox is the common case of that. There a
 * press has to end somewhere the student can type: in the rail's own "Ask
 * anything" field, with the rail opened first if it is standing as its handle
 * (which is how it starts under 1100 px, lib/tutor-rail.ts).
 *
 * The rail is found by what it is called, because that is all it publishes:
 * its field and its handle carry `aria-label`s out of the dictionary and no
 * id. The caller passes those two names in the language on screen;
 * tests/pack-tutor-entry.test.ts holds the rail to still wearing them.
 */

/** Where the rail is drawn and the sheet is not: Tailwind's `md`. */
export const TUTOR_RAIL_MEDIA = "(min-width: 48rem)";
/** What the shell opens the sheet on. */
export const OPEN_TUTOR_EVENT = "open-ai-tutor";
/**
 * How many frames to wait for the rail's field after its handle is pressed.
 * The field mounts on the render after the press; a second's worth is for a
 * main thread that is busy drawing a pack.
 */
export const RAIL_FIELD_FRAMES = 60;

/** The accessible names the rail's controls carry, in the language on screen. */
export type TutorRailNames = {
  /** `tutor.askAnything` — the field. */
  field: string;
  /** `tutor.expand` — the handle of a collapsed rail. */
  expand: string;
};

/** Has a box. `offsetParent` cannot say so here: the rail is `position: fixed`. */
function drawn(el: Element): boolean {
  return el.getClientRects().length > 0;
}

function named<T extends HTMLElement>(selector: string, name: string): T | undefined {
  return Array.from(document.querySelectorAll<T>(selector)).find(
    (el) => el.getAttribute("aria-label") === name && drawn(el),
  );
}

/**
 * Open the typed tutor and leave the student in it.
 *
 * Under `md`: the event, as before — the sheet opens and takes focus itself.
 * From `md` up: focus the rail's field, pressing the rail's handle first when
 * it is collapsed. No event there, so the sheet's state stays closed. If the
 * rail cannot be found at all the event is still sent, which is what this
 * button did before and is the one thing left to try.
 */
export function openTypedTutor(names: TutorRailNames): void {
  const sendEvent = () => { window.dispatchEvent(new CustomEvent(OPEN_TUTOR_EVENT)); };
  if (!window.matchMedia(TUTOR_RAIL_MEDIA).matches) { sendEvent(); return; }

  const field = () => named<HTMLInputElement>("input[aria-label]", names.field);
  const open = field();
  if (open) { open.focus(); return; }

  const handle = named<HTMLButtonElement>('button[aria-expanded="false"]', names.expand);
  if (!handle) { sendEvent(); return; }
  handle.click();
  let frames = 0;
  const look = () => {
    const mounted = field();
    if (mounted) { mounted.focus(); return; }
    if (++frames < RAIL_FIELD_FRAMES) requestAnimationFrame(look);
  };
  requestAnimationFrame(look);
}
