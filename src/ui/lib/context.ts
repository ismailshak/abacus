/** The store and config, provided by Shell.svelte to every component below it. */
import { getContext, setContext } from "svelte";
import type { Config } from "../../shared/types.ts";
import type { BoardStore } from "./store.svelte.ts";

export interface AppContext {
  store: BoardStore;
  config: Config;
}

const KEY = Symbol("abacus");

export function setApp(ctx: AppContext): void {
  setContext(KEY, ctx);
}

export function getApp(): AppContext {
  const ctx = getContext<AppContext | undefined>(KEY);
  if (!ctx) throw new Error("getApp() called outside Shell");
  return ctx;
}
