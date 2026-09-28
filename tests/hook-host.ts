/**
 * A component or hook run for real, with its effects, and no DOM.
 *
 * The suite has no renderer that runs effects: `renderToString` never does, and
 * there is no jsdom here. So a hook whose whole job is in `useLayoutEffect` — or
 * a prop whose value only exists on the element a component returns — was
 * either tested by reading its source or not at all. This is the missing piece:
 * a small stand-in for React's hook dispatcher that keeps state between renders
 * by call order, the way React does, runs layout effects then passive effects
 * after every render when their dependencies change, and re-renders while a
 * setter changed something. The function under test is the real one, imported
 * from the app; only the scheduler is ours.
 *
 * What it is not: a reconciler. The children a component returns are elements,
 * not rendered — which is exactly what a test that wants to read a prop off
 * one of them needs.
 */
import * as React from "react";

type Dispatcher = Record<string, unknown>;
const internals = (React as unknown as {
  __CLIENT_INTERNALS_DO_NOT_USE_OR_WARN_USERS_THEY_CANNOT_UPGRADE: { H: Dispatcher | null };
}).__CLIENT_INTERNALS_DO_NOT_USE_OR_WARN_USERS_THEY_CANNOT_UPGRADE;

type Deps = readonly unknown[] | undefined;
type EffectSlot = { deps: Deps; cleanup?: () => void };
type Context = { _currentValue?: unknown; $$typeof?: symbol };

const changed = (a: Deps, b: Deps) =>
  !a || !b || a.length !== b.length || a.some((v, k) => !Object.is(v, b[k]));

export type HookHost<P, R> = {
  /** Render with these props, run the effects, and settle any state they set. */
  render(props: P): R;
  /** The last thing the function returned. */
  readonly last: R;
  /** Render again with the last props: what a state change from outside (a timer) does. */
  flush(): R;
  /** Run every cleanup, as React does on unmount. */
  unmount(): void;
};

/**
 * Host `fn` (a hook or a component called as a function). `contexts` answers
 * `useContext`/`use` for the contexts the code reads; any other context answers
 * its default value.
 */
export function hookHost<P, R>(fn: (props: P) => R, contexts: Map<unknown, unknown> = new Map()): HookHost<P, R> {
  const slots: unknown[] = [];
  let i = 0;
  let dirty = false;
  let props: P;
  let last: R;
  let layout: (() => void)[] = [];
  let passive: (() => void)[] = [];
  const effects: EffectSlot[] = [];

  const effect = (queue: () => (() => void)[]) => (create: () => void | (() => void), deps?: Deps) => {
    const at = i++;
    const prev = slots[at] as EffectSlot | undefined;
    if (prev && !changed(prev.deps, deps)) return;
    const slot: EffectSlot = prev ?? { deps };
    slot.deps = deps;
    if (!prev) { slots[at] = slot; effects.push(slot); }
    queue().push(() => {
      slot.cleanup?.();
      const c = create();
      slot.cleanup = typeof c === "function" ? c : undefined;
    });
  };
  const read = (ctx: Context) => (contexts.has(ctx) ? contexts.get(ctx) : ctx._currentValue);
  const memo = <T,>(make: () => T, deps: Deps): T => {
    const at = i++;
    const prev = slots[at] as { deps: Deps; value: T } | undefined;
    if (prev && !changed(prev.deps, deps)) return prev.value;
    const cell = { deps, value: make() };
    slots[at] = cell;
    return cell.value;
  };
  const state = <T,>(init: T | (() => T)): [T, (v: T | ((was: T) => T)) => void] => {
    const at = i++;
    if (!(at in slots)) {
      const cell = {
        value: typeof init === "function" ? (init as () => T)() : init,
        set: (v: T | ((was: T) => T)) => {
          const next = typeof v === "function" ? (v as (was: T) => T)(cell.value) : v;
          if (Object.is(next, cell.value)) return;
          cell.value = next;
          dirty = true;
        },
      };
      slots[at] = cell;
    }
    const cell = slots[at] as { value: T; set: (v: T | ((was: T) => T)) => void };
    return [cell.value, cell.set];
  };

  const dispatcher: Dispatcher = {
    useState: state,
    useReducer: <S, A>(reducer: (s: S, a: A) => S, init: S) => {
      const [s, set] = state(init);
      return [s, (a: A) => set((was) => reducer(was, a))];
    },
    useRef: <T,>(v: T) => {
      const at = i++;
      if (!(at in slots)) slots[at] = { current: v };
      return slots[at];
    },
    useEffect: effect(() => passive),
    useLayoutEffect: effect(() => layout),
    useInsertionEffect: effect(() => layout),
    useMemo: memo,
    useCallback: <T,>(f: T, deps: Deps) => memo(() => f, deps),
    useContext: read,
    use: (x: Context) => {
      if (x && x.$$typeof === Symbol.for("react.context")) return read(x);
      throw new Error("hook-host: use() of a promise is not supported");
    },
    useSyncExternalStore: (_subscribe: unknown, get: () => unknown) => get(),
    useId: () => ":host:",
    useDebugValue: () => {},
    useTransition: () => [false, (f: () => void) => f()],
    useDeferredValue: <T,>(v: T) => v,
    useOptimistic: <T,>(v: T) => [v, () => {}],
    useActionState: () => { throw new Error("hook-host: useActionState is not supported"); },
    useEffectEvent: <T,>(f: T) => f,
  };

  const once = (): R => {
    const was = internals.H;
    internals.H = dispatcher;
    i = 0;
    try {
      last = fn(props);
    } finally {
      internals.H = was;
    }
    const [l, p] = [layout, passive];
    layout = [];
    passive = [];
    for (const run of l) run();
    for (const run of p) run();
    return last;
  };
  const settle = (): R => {
    let out = once();
    for (let n = 0; dirty; n++) {
      if (n > 50) throw new Error("hook-host: still re-rendering after 50 passes");
      dirty = false;
      out = once();
    }
    return out;
  };

  return {
    render(next: P) {
      props = next;
      dirty = false;
      return settle();
    },
    get last() { return last; },
    flush() {
      return settle();
    },
    unmount() {
      for (const e of effects) e.cleanup?.();
    },
  };
}

/** Every element in a returned tree, depth first — children, and elements passed as props. */
export function* elements(node: unknown): Generator<{ type: unknown; props: Record<string, unknown> }> {
  if (Array.isArray(node)) {
    for (const n of node) yield* elements(n);
    return;
  }
  if (!node || typeof node !== "object" || !("props" in node)) return;
  const el = node as { type: unknown; props: Record<string, unknown> };
  yield el;
  for (const v of Object.values(el.props ?? {})) yield* elements(v);
}
