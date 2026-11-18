/** Graceful shutdown with a bounded drain. Runtime-free: main.ts wires it to signals and stdin. */

/** How long a graceful shutdown waits for in-flight bd calls before exiting anyway. */
export const DRAIN_MS = 2000;

export interface ShutdownDeps {
  /** Stop the store: no more reloads or watches. */
  stop(): void;
  /** Resolves once every queued write and reload has finished. */
  idle(): Promise<void>;
  exit(code: number): void;
  /** Longest wait for `idle`; defaults to DRAIN_MS. */
  drainMs?: number;
}

export interface Shutdown {
  /** Stop the store, let the queue drain for at most drainMs, then exit 0. Repeat calls share the first shutdown. */
  graceful(): Promise<void>;
  /** For signals: the first call is graceful(), a repeat while shutting down exits at once. */
  signal(): void;
}

export function createShutdown({ stop, idle, exit, drainMs = DRAIN_MS }: ShutdownDeps): Shutdown {
  let running: Promise<void> | undefined;
  const graceful = (): Promise<void> => {
    running ??= (async () => {
      stop();
      let timer: ReturnType<typeof setTimeout> | undefined;
      const timeout = new Promise<void>((resolve) => {
        timer = setTimeout(resolve, drainMs);
      });
      await Promise.race([idle().catch(() => undefined), timeout]);
      clearTimeout(timer);
      exit(0);
    })();
    return running;
  };
  return {
    graceful,
    signal() {
      if (running) exit(0);
      else void graceful();
    },
  };
}
