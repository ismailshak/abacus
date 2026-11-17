import { svelte } from "@sveltejs/vite-plugin-svelte";
import { defineConfig } from "vite";

const apiPort = process.env.ABACUS_PORT ?? "4747";

export default defineConfig({
  root: "src/ui",
  plugins: [svelte()],
  build: { outDir: "../../dist/ui", emptyOutDir: true },
  server: {
    port: 5173,
    strictPort: true,
    proxy: {
      "/api": { target: `http://127.0.0.1:${apiPort}`, ws: true },
      "/theme.css": `http://127.0.0.1:${apiPort}`,
      "/theme-fonts": `http://127.0.0.1:${apiPort}`,
    },
  },
});
