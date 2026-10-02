/**
 * Just enough of a browser for React to mount one screen and run its effects.
 *
 * The suite has no DOM, so the share page's wiring was held by reading its
 * source — and a review showed what that misses: delete the line that records
 * the route's answer and every test still passed, on a page that then never
 * drew a Save button for anyone. What the source says and what the page does
 * are different claims, and only mounting it tests the second.
 *
 * This is not jsdom and does not try to be. It is the tree operations React's
 * client renderer calls (create, append, insert, remove, attributes, text),
 * listeners that are stored and never fired, and the handful of window globals
 * tests/share-page-live.test.ts's subject reads: location, history, the two
 * storages. Nothing lays out and nothing paints; a test reads the tree back
 * with `visibleText` and `find`.
 *
 * Install it before React's client is imported — it decides whether there is a
 * DOM once, when the module loads.
 */

type Listener = unknown;

export class FakeNode {
  parentNode: FakeNode | null = null;
  childNodes: FakeNode[] = [];
  ownerDocument: FakeDocument | null = null;
  nodeValue: string | null = null;
  constructor(public nodeType: number, public nodeName: string) {}

  get firstChild(): FakeNode | null { return this.childNodes[0] ?? null; }
  get lastChild(): FakeNode | null { return this.childNodes[this.childNodes.length - 1] ?? null; }
  get nextSibling(): FakeNode | null {
    const all = this.parentNode?.childNodes;
    return all ? all[all.indexOf(this) + 1] ?? null : null;
  }
  get previousSibling(): FakeNode | null {
    const all = this.parentNode?.childNodes;
    return all ? all[all.indexOf(this) - 1] ?? null : null;
  }
  appendChild<T extends FakeNode>(child: T): T {
    child.parentNode?.removeChild(child);
    child.parentNode = this;
    this.childNodes.push(child);
    return child;
  }
  insertBefore<T extends FakeNode>(child: T, before: FakeNode | null): T {
    if (!before) return this.appendChild(child);
    child.parentNode?.removeChild(child);
    child.parentNode = this;
    this.childNodes.splice(this.childNodes.indexOf(before), 0, child);
    return child;
  }
  removeChild<T extends FakeNode>(child: T): T {
    const at = this.childNodes.indexOf(child);
    if (at >= 0) this.childNodes.splice(at, 1);
    child.parentNode = null;
    return child;
  }
  contains(other: FakeNode | null): boolean {
    for (let n = other; n; n = n.parentNode) if (n === this) return true;
    return false;
  }
  get textContent(): string {
    if (this.nodeType === 3) return this.nodeValue ?? "";
    return this.childNodes.map((c) => c.textContent).join("");
  }
  set textContent(value: string) {
    if (this.nodeType === 3) { this.nodeValue = value; return; }
    for (const c of this.childNodes) c.parentNode = null;
    this.childNodes = [];
    if (value) this.appendChild(this.ownerDocument!.createTextNode(value));
  }
  get data(): string { return this.nodeValue ?? ""; }
  set data(value: string) { this.nodeValue = value; }
  addEventListener(type: string, listener: Listener): void { void type; void listener; }
  removeEventListener(type: string, listener: Listener): void { void type; void listener; }
  dispatchEvent(): boolean { return true; }
}

export class FakeElement extends FakeNode {
  namespaceURI = "http://www.w3.org/1999/xhtml";
  attributes = new Map<string, string>();
  dataset: Record<string, string> = {};
  style: Record<string, unknown>;
  constructor(public tagName: string) {
    super(1, tagName);
    const bag: Record<string, unknown> = {};
    bag.setProperty = (name: string, value: string) => { bag[name] = value; };
    bag.removeProperty = (name: string) => { delete bag[name]; };
    this.style = bag;
  }
  get localName(): string { return this.tagName.toLowerCase(); }
  setAttribute(name: string, value: unknown): void { this.attributes.set(name, String(value)); }
  getAttribute(name: string): string | null { return this.attributes.get(name) ?? null; }
  hasAttribute(name: string): boolean { return this.attributes.has(name); }
  removeAttribute(name: string): void { this.attributes.delete(name); }
  setAttributeNS(_ns: string | null, name: string, value: unknown): void { this.setAttribute(name, value); }
  removeAttributeNS(_ns: string | null, name: string): void { this.removeAttribute(name); }
  focus(): void {}
  blur(): void {}
  getBoundingClientRect() { return { top: 0, left: 0, bottom: 0, right: 0, width: 0, height: 0, x: 0, y: 0 }; }
  getClientRects() { return []; }
  querySelectorAll(): FakeElement[] { return []; }
  querySelector(): FakeElement | null { return null; }
  getElementsByTagName(): FakeElement[] { return []; }
}

export class FakeDocument extends FakeNode {
  documentElement: FakeElement;
  head: FakeElement;
  body: FakeElement;
  defaultView: unknown = null;
  readyState = "complete";
  referrer = "";
  cookie = "";
  constructor() {
    super(9, "#document");
    this.ownerDocument = null;
    this.documentElement = this.createElement("html");
    this.head = this.createElement("head");
    this.body = this.createElement("body");
    this.appendChild(this.documentElement);
    this.documentElement.appendChild(this.head);
    this.documentElement.appendChild(this.body);
  }
  get activeElement(): FakeElement { return this.body; }
  createElement(tag: string): FakeElement {
    const el = new FakeElement(tag.toUpperCase());
    el.ownerDocument = this;
    return el;
  }
  createElementNS(ns: string, tag: string): FakeElement {
    const el = this.createElement(tag);
    el.namespaceURI = ns;
    return el;
  }
  createTextNode(text: string): FakeNode {
    const n = new FakeNode(3, "#text");
    n.nodeValue = text;
    n.ownerDocument = this;
    return n;
  }
  createComment(text: string): FakeNode {
    const n = new FakeNode(8, "#comment");
    n.nodeValue = text;
    n.ownerDocument = this;
    return n;
  }
  querySelectorAll(): FakeElement[] { return []; }
  querySelector(): FakeElement | null { return null; }
  getElementsByTagName(): FakeElement[] { return []; }
  getElementById(): FakeElement | null { return null; }
}

/**
 * A Storage that keeps what it is given, for `localStorage` and `sessionStorage`.
 *
 * Its own keys are the stored ones, as a browser's are: `Object.keys(localStorage)`
 * is how lib/auth-hint.ts asks whether a session is held, and a plain object
 * answered with the names of its six methods — "signed out", whatever was in
 * it. To make one that misbehaves, assign the method (`s.setItem = …`); a
 * spread copies the stored keys and none of the methods.
 */
export function fakeStorage(seed: Record<string, string> = {}): Storage {
  const map = new Map(Object.entries(seed));
  const api = {
    get length() { return map.size; },
    key: (i: number) => [...map.keys()][i] ?? null,
    getItem: (k: string) => map.get(k) ?? null,
    setItem: (k: string, v: string) => { map.set(k, String(v)); },
    removeItem: (k: string) => { map.delete(k); },
    clear: () => { map.clear(); },
  };
  return new Proxy(api, {
    ownKeys: () => [...map.keys()],
    getOwnPropertyDescriptor: (target, key) =>
      typeof key === "string" && map.has(key)
        ? { value: map.get(key), enumerable: true, configurable: true, writable: true }
        : Reflect.getOwnPropertyDescriptor(target, key),
  }) as Storage;
}

export type FakeWindow = {
  document: FakeDocument;
  location: { pathname: string; search: string; hash: string; href: string; origin: string; reload(): void };
  history: { replaceState(state: unknown, unused: string, url: string): void; replaced: string[] };
  localStorage: Storage;
  sessionStorage: Storage;
  /** Run the window's listeners for `type` — a `storage` event is another tab writing. */
  emit(type: string): void;
};

/**
 * Put a window on `globalThis`, opened at `url`. `history.replaceState` moves
 * `location` as a browser's does, so a test can read the address back.
 */
export function installWindow(url: string, storage: { local?: Storage; session?: Storage } = {}): FakeWindow {
  const document = new FakeDocument();
  const origin = "https://stydra.test";
  const at = new URL(url, origin);
  const location = {
    pathname: at.pathname,
    search: at.search,
    hash: at.hash,
    href: at.href,
    origin,
    reload() {},
  };
  const history = {
    replaced: [] as string[],
    replaceState(_state: unknown, _unused: string, next: string) {
      const to = new URL(next, origin);
      location.pathname = to.pathname;
      location.search = to.search;
      location.hash = to.hash;
      location.href = to.href;
      history.replaced.push(`${to.pathname}${to.search}${to.hash}`);
    },
  };
  // The window's own listeners are kept, unlike a node's: a screen that
  // subscribes to `storage` is told about another tab's sign-in through one.
  const heard: Record<string, Set<() => void>> = {};
  const win = {
    document,
    location,
    history,
    localStorage: storage.local ?? fakeStorage(),
    sessionStorage: storage.session ?? fakeStorage(),
    navigator: { userAgent: "node", language: "en" },
    addEventListener(type: string, listener: () => void) { (heard[type] ??= new Set()).add(listener); },
    removeEventListener(type: string, listener: () => void) { heard[type]?.delete(listener); },
    dispatchEvent() { return true; },
    getComputedStyle: () => ({ getPropertyValue: () => "" }),
    getSelection: () => null,
    matchMedia: () => ({ matches: false, addEventListener() {}, removeEventListener() {} }),
    requestAnimationFrame: (cb: () => void) => setTimeout(cb, 0),
    cancelAnimationFrame: (id: ReturnType<typeof setTimeout>) => clearTimeout(id),
    requestIdleCallback: (cb: () => void) => setTimeout(cb, 0),
    cancelIdleCallback: (id: ReturnType<typeof setTimeout>) => clearTimeout(id),
    HTMLElement: FakeElement,
    HTMLIFrameElement: class {},
    Node: FakeNode,
    Element: FakeElement,
  };
  document.defaultView = win;
  const g = globalThis as Record<string, unknown>;
  for (const [k, v] of Object.entries(win)) {
    if (k === "navigator") continue;
    Object.defineProperty(g, k, { value: v, configurable: true, writable: true });
  }
  for (const k of ["window", "self"]) Object.defineProperty(g, k, { value: g, configurable: true, writable: true });
  return Object.assign(win, { emit: (type: string) => { for (const l of [...(heard[type] ?? [])]) l(); } });
}

/** Whether CSS would hide this element: the `invisible` class, or an ancestor's. */
function hidden(el: FakeElement): boolean {
  return (el.getAttribute("class") ?? "").split(/\s+/).includes("invisible");
}

/** Every element under `root`, in document order, with whether it can be seen. */
export function elements(root: FakeNode, seen = true): { el: FakeElement; visible: boolean }[] {
  const out: { el: FakeElement; visible: boolean }[] = [];
  for (const child of root.childNodes) {
    if (!(child instanceof FakeElement)) continue;
    const visible = seen && !hidden(child);
    out.push({ el: child, visible });
    out.push(...elements(child, visible));
  }
  return out;
}

/** The text a reader can see: nothing under an `invisible` element. */
export function visibleText(root: FakeNode): string {
  let out = "";
  for (const child of root.childNodes) {
    if (child.nodeType === 3) out += child.nodeValue ?? "";
    else if (child instanceof FakeElement && !hidden(child)) out += ` ${visibleText(child)} `;
  }
  return out.replace(/\s+/g, " ").trim();
}
