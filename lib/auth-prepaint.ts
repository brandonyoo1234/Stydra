/**
 * The account form before React owns it.
 *
 * /auth is a static page, and it used to ship nothing but "Loading…": the
 * form waited on `useSearchParams`, which a prerender cannot answer, and on a
 * storage read that only a browser can make. On Slow 4G the email field
 * appeared after about ten seconds — to the visitor an advert had just paid
 * for, who had tapped a button that said "Sign up".
 *
 * The form is in the HTML now, but a sign-in form is a claim that the reader
 * is signed out, and the page must not make it before something that can know
 * has said so (lib/auth-screen.ts). So the form is drawn hidden, and this
 * module is what shows it, without JavaScript from the page's bundles:
 *
 * - `data-auth="out"` on <html> is app/layout.tsx's head script: storage was
 *   read and holds no Supabase token. A token, or storage that threw (which
 *   leaves the attribute off), keeps the form hidden and "Loading…" up.
 * - `data-auth-early="signup"` is `prepaintScript` below, inline in the page
 *   just above the form: the address asks for sign-up and carries no sign-in
 *   (no OAuth `code`, no `access_token`, no auth error). Everything else —
 *   a login visit, a returning OAuth redirect — waits for React, which is
 *   what it did before. The static form is the sign-up form, so it is only
 *   ever shown to a visit that asked for sign-up.
 *
 * Typing is kept. Whatever is in the two fields when React hydrates is
 * adopted into its state before its first re-render (which would otherwise
 * write the empty state back over it), and a submit before React is ready is
 * held here and replayed once the page knows the reader is signed out.
 */
import { INTENT_PARAM } from "@/lib/auth-intent";
import { IN_APP_TOKENS, isInAppBrowser } from "@/lib/webview";

/** The query the static HTML is rendered for. See the module comment. */
export const PREPAINT_QUERY = `${INTENT_PARAM}=signup`;

/** The account form's id, which the early submit listener matches. */
export const FORM_ID = "auth-form";

/** Where the early submit listener keeps its state, on `window`. */
export const EARLY_KEY = "__authEarly";

const EARLY_ATTR = "data-auth-early";
const QUEUED_ATTR = "data-auth-queued";
const WEBVIEW_ATTR = "data-auth-webview";

/**
 * The stylesheet the static form is shown by.
 *
 * `[data-auth-prepaint]` exists only while the page is "unasked" — the HTML
 * and the hydration pass. After that React removes the attribute from the
 * form (and the "wait" line with it), so these rules never outlive the moment
 * they are about.
 *
 * The webview rules are the Google button's: it is hidden in Instagram's and
 * Facebook's browsers, which refuse Google's consent screen, but that is a
 * decision `useInAppBrowser` makes after hydration. Until then this hides it
 * by user agent and gives the form the top margin it will have without it, so
 * the form does not jump when the button goes.
 */
export const PREPAINT_CSS = [
  `[data-auth-prepaint="form"]{display:none}`,
  `html[data-auth="out"][${EARLY_ATTR}="signup"] [data-auth-prepaint="form"]{display:block}`,
  `html[data-auth="out"][${EARLY_ATTR}="signup"] [data-auth-prepaint="wait"]{display:none}`,
  `html[${WEBVIEW_ATTR}] [data-auth-google]{display:none}`,
  `html[${WEBVIEW_ATTR}] [data-auth-google]+form{margin-top:2rem}`,
  `html[${QUEUED_ATTR}] #${FORM_ID} [type="submit"]{opacity:.6}`,
].join("");

/**
 * The inline script, in the page above the form.
 *
 * Plain ES5 and self-contained, because it runs while the HTML is parsed,
 * before any of the page's JavaScript. Three things, each on its own:
 *
 * 1. A capture-phase `submit` listener on the document, registered first so
 *    nothing below can stop it. Until React claims the form it cancels the
 *    native submission (a POST back to this page, which would reload it and
 *    lose both fields; the form's `method="post"` and nameless inputs are what
 *    keep the credentials out of the URL and the body if this listener never
 *    ran) and remembers that somebody pressed it. `stopPropagation` keeps
 *    React's own handler, which listens on the document in the bubble phase,
 *    from sending it early.
 * 2. `data-auth-webview` from the user agent — the same tokens as
 *    lib/webview.ts, which is where they come from.
 * 3. `data-auth-early="signup"` when the address asks for sign-up and does
 *    not carry a sign-in — the same test as `addressCarriesSignIn`.
 */
export function prepaintScript(): string {
  const J = JSON.stringify;
  const tokens = IN_APP_TOKENS.map((token) => token.toLowerCase());
  return (
    `(function(){var w=window,d=document,r=d.documentElement;` +
    `if(!w[${J(EARLY_KEY)}]){var s=w[${J(EARLY_KEY)}]={live:false,queued:false};` +
    `d.addEventListener("submit",function(e){if(s.live)return;var f=e.target;` +
    `if(!f||!f.getAttribute||f.getAttribute("id")!==${J(FORM_ID)})return;` +
    `e.preventDefault();e.stopPropagation();s.queued=true;r.setAttribute(${J(QUEUED_ATTR)},"");},true);}` +
    `try{var u=String(navigator.userAgent||"").toLowerCase(),t=${J(tokens)};` +
    `for(var i=0;i<t.length;i++){if(u.indexOf(t[i])>=0){r.setAttribute(${J(WEBVIEW_ATTR)},"");break;}}}catch(e){}` +
    `try{var q=new URLSearchParams(location.search),h=location.hash,` +
    `g=new URLSearchParams(h.charAt(0)==="#"?h.slice(1):h);` +
    `if(q.get(${J(INTENT_PARAM)})==="signup"&&!q.has("code")&&!g.get("access_token")&&!g.has("error_description"))` +
    `r.setAttribute(${J(EARLY_ATTR)},"signup");}catch(e){}})();`
  );
}

/**
 * The value a field should hold after hydration: React's if it has one, else
 * whatever was typed into the static field before React arrived.
 */
export function adoptEarly(current: string, early: string | null | undefined): string {
  return current || early || "";
}

type EarlyState = { live: boolean; queued: boolean };
type EarlyHost = {
  [EARLY_KEY]?: EarlyState;
  document: { documentElement: { removeAttribute(name: string): void } };
};

/**
 * Hand the form to React, and say whether it was submitted before that.
 *
 * Called once the page knows the reader is signed out. From then on the early
 * listener lets every submit through to React's handler. `false` when there
 * was no early listener at all — a client-side navigation to /auth, where the
 * inline script was rendered by React and so never ran.
 */
export function claimEarlySubmit(host: EarlyHost = window as unknown as EarlyHost): boolean {
  const early = host[EARLY_KEY];
  if (!early) return false;
  early.live = true;
  const queued = early.queued;
  early.queued = false;
  host.document.documentElement.removeAttribute(QUEUED_ATTR);
  return queued;
}

/**
 * The webview mark for a page React drew itself.
 *
 * The inline script only runs when /auth is the document that loaded; after
 * a client-side navigation the Google button would otherwise flash in a
 * webview until `useInAppBrowser`'s effect removes it.
 */
export function markWebview(
  userAgent: string | null | undefined,
  root: { setAttribute(name: string, value: string): void } = document.documentElement,
): boolean {
  if (!isInAppBrowser(userAgent)) return false;
  root.setAttribute(WEBVIEW_ATTR, "");
  return true;
}
