import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";

const API = `http://localhost:${process.env.PORT ?? 4000}`;

export default defineConfig({
  plugins: [react(), tailwindcss()],
  server: {
    port: 5173,
    proxy: { "/api": API, "/uploads": API },
  },
  build: { outDir: "dist/client", emptyOutDir: true },
  test: { environment: "node", include: ["tests/**/*.test.ts"], fileParallelism: false },
} as any);
