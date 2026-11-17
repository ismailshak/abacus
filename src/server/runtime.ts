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
  /** Serve an embedded/built UI asset for a URL pathname (e.g. "/assets/x.js"), or null if there is none. */
  staticAsset(pathname: string): Promise<Response | null>;
}
