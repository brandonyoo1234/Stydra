/**
 * The one door `/` has to `motion`: everything on the landing page that moves
 * reaches the library through an `import()` of this file, and only this file.
 *
 * The hero window wants `motion`'s elements and the scroll story wants its
 * scroll hooks too, and when each asked for its own half with its own
 * `import()`, the bundler gave each half its own copy of the library — about
 * 47 KB compressed each, so a laptop that scrolled to the story downloaded
 * `motion` twice. Two `import()`s of the same module are one chunk, fetched
 * once, whichever asks first.
 */
export { MOTION_KIT } from "./motion-kit";
export { default as ScrollStoryMotion } from "./ScrollStoryMotion";
