/**
 * The app's ELK: the API half on the main thread, the layout itself in a web
 * worker, so laying out a big graph never blocks input. Created on first use.
 */
import ELK from "elkjs/lib/elk-api.js";
import workerUrl from "elkjs/lib/elk-worker.min.js?url";
import type { ElkLike } from "./layout.ts";

let elk: ElkLike | null = null;

export function elkRunner(): ElkLike {
  elk ??= new ELK({ workerUrl });
  return elk;
}
