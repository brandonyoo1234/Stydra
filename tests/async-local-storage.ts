/**
 * `globalThis.AsyncLocalStorage`, set before anything from `next` is loaded.
 *
 * Next's server stores read it off the global when their module is first
 * evaluated, and a store built without it throws on every later use
 * ("AsyncLocalStorage accessed in runtime where it is not available"). The
 * tests that render a page set the global inside the function that renders,
 * which is early enough only while nothing imported at the top of the file
 * reaches `next/navigation`. components/LocaleLinks.tsx now does, through the
 * English link's client child and the language provider, so a file that
 * imports the row statically imports this first. Imports are evaluated in
 * order, which is the whole mechanism.
 */
import { AsyncLocalStorage } from "node:async_hooks";

(globalThis as { AsyncLocalStorage?: unknown }).AsyncLocalStorage ??= AsyncLocalStorage;
