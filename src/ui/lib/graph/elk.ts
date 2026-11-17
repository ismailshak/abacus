/**
 * The app's ELK: the API half on the main thread, the layout itself in a web
 * worker, so laying out a big graph never blocks input. Created on first use.
 */
import ELK from "elkjs/lib/elk-api.js";
import workerUrl from "elkjs/lib/elk-worker.min.js?url";
import { ELK_OPTIONS, type ElkLike } from "./layout.ts";

let elk: ElkLike | null = null;

export function elkRunner(): ElkLike {
  elk ??= new ELK({ workerUrl });
  return elk;
}

/**
 * Start the worker and run one tiny layout with the real options once the app is
 * idle, so the first graph opened skips the cold start (~150 ms: loading the
 * worker script and warming ELK up). Returns a cancel for the pending callback.
 */
export function warmElk(): () => void {
  const run = () => {
    const children = [
      { id: "a", width: 10, height: 10 },
      { id: "b", width: 10, height: 10 },
    ];
    const edges = [{ id: "ab", sources: ["a"], targets: ["b"] }];
    elkRunner()
      .layout({ id: "warm", layoutOptions: ELK_OPTIONS, children, edges })
      .catch(() => {}); // a failed warm-up costs nothing; the real layout reports its own errors
  };
  if (typeof requestIdleCallback === "function") {
    const handle = requestIdleCallback(run, { timeout: 5000 });
    return () => cancelIdleCallback(handle);
  }
  const timer = setTimeout(run, 1000);
  return () => clearTimeout(timer);
}
