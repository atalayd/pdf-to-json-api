import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";
import path from "path";

const port = Number(process.env.WEB_PORT ?? "3401");
const apiPort = Number(process.env.PORT ?? "3400");
if (Number.isNaN(port) || port <= 0) {
  throw new Error(`Invalid WEB_PORT value: "${process.env.WEB_PORT}"`);
}
const basePath = process.env.BASE_PATH ?? "/";

export default defineConfig({
  base: basePath,
  plugins: [react(), tailwindcss()],
  envDir: path.resolve(import.meta.dirname, "..", ".."),
  resolve: {
    alias: {
      "@": path.resolve(import.meta.dirname, "src"),
    },
    dedupe: ["react", "react-dom"],
  },
  root: path.resolve(import.meta.dirname),
  build: {
    outDir: path.resolve(import.meta.dirname, "dist/public"),
    emptyOutDir: true,
    rollupOptions: {
      output: {
        // Libraries change less often than the app, so they get their own
        // files and stay cached between deploys.
        manualChunks(id) {
          if (!id.includes("node_modules")) return undefined;
          if (id.includes("@clerk")) return "clerk";
          if (id.includes("recharts") || id.includes("/d3-") || id.includes("victory-vendor")) return "charts";
          if (id.includes("framer-motion") || id.includes("motion-dom") || id.includes("motion-utils")) return "motion";
          if (id.includes("@radix-ui") || id.includes("/cmdk/") || id.includes("/vaul/")) return "radix";
          return "vendor";
        },
      },
    },
  },
  server: {
    port,
    strictPort: true,
    host: "localhost",
    proxy: {
      "/api": `http://127.0.0.1:${apiPort}`,
    },
    fs: {
      strict: true,
    },
  },
  preview: {
    port,
    host: "localhost",
  },
});
