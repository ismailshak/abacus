import type { UpgradeWebSocket } from "hono/ws";

/** Result of a child program that has exited. */
export interface SpawnResult {
  /** Exit code; non-zero (or -1 when killed, e.g. by the timeout) means failure. */
  code: number;
  /** True when the process was killed because it ran past `timeoutMs`. */
  timedOut?: boolean;
  stdout: string;
  stderr: string;
}

export interface SpawnOptions {
  cwd: string;
  /** Extra environment variables, merged over the server's own environment. */
  env?: Record<string, string>;
  /** Kill the process after this many milliseconds. */
  timeoutMs?: number;
  /** Text written to the program's stdin, which is then closed. Absent: stdin is closed at once. */
  stdin?: string;
}

/**
 * Everything runtime-specific that server code needs. Types only: the entry
 * file (src/server/main.ts) implements this with the host runtime and injects it, so
 * porting to another runtime is a one-file change.
 */
export interface Runtime {
  /** Value of an environment variable. */
  env(name: string): string | undefined;
  /** The user's home directory. */
  homeDir(): string;
  /** Read a UTF-8 text file. Resolves to null when the file does not exist; rejects on other errors. */
  readTextFile(path: string): Promise<string | null>;
  /** Read a binary file. Resolves to null when the file does not exist; rejects on other errors. */
  readFile(path: string): Promise<Uint8Array<ArrayBuffer> | null>;
  /** Write a UTF-8 text file, replacing it, and create its parent directories if needed. */
  writeTextFile(path: string, text: string): Promise<void>;
  /** File and directory names directly inside a directory. Resolves to [] when it does not exist. */
  listDir(path: string): Promise<string[]>;
  /** Serve an embedded/built UI asset for a URL pathname (e.g. "/assets/x.js"), or null if there is none. */
  staticAsset(pathname: string): Promise<Response | null>;
  /**
   * Run a program with an argument array (no shell), stdin closed (or fed `stdin`), and collect its output.
   * Rejects only when the program cannot be started (e.g. not on PATH).
   */
  spawn(cmd: string[], opts: SpawnOptions): Promise<SpawnResult>;
  /**
   * Watch a directory tree. onEvent gets the changed path relative to `dir`
   * when known, else null. Returns a function that stops watching. Throws if
   * the directory cannot be watched.
   */
  watch(dir: string, onEvent: (path: string | null) => void): () => void;
  /** Hono WebSocket upgrade helper for the host runtime. */
  upgradeWebSocket: UpgradeWebSocket;
}
