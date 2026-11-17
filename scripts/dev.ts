// Runs the Bun API (watch mode) and the Vite dev server together. Vite proxies /api to the API.
const apiPort = process.env.ABACUS_PORT ?? "4747";
const env = { ...process.env, ABACUS_PORT: apiPort };

const procs = [
  Bun.spawn(["bun", "--watch", "src/server/main.ts"], { env, stdout: "inherit", stderr: "inherit" }),
  Bun.spawn(["bunx", "--bun", "vite"], { env, stdout: "inherit", stderr: "inherit" }),
];

const stop = () => {
  for (const p of procs) p.kill();
};
process.on("SIGINT", stop);
process.on("SIGTERM", stop);

// If either process exits, take the other down and exit with its code.
const code = await Promise.race(procs.map((p) => p.exited));
stop();
process.exit(code);

export {};
