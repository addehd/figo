import { defineConfig } from "vite";
import { viteSingleFile } from "vite-plugin-singlefile";
import react from "@vitejs/plugin-react";

// https://vitejs.dev/config/
export default defineConfig(({ command }) => ({
  root: "./ui-src",
  plugins: [
    react(),
    ...(command === "build" ? [viteSingleFile()] : []),
  ],
  server: {
    host: true,
    port: 5173,
    strictPort: true,
  },
  build: {
    target: "ES2017",
    assetsInlineLimit: 100000000,
    chunkSizeWarningLimit: 100000000,
    cssCodeSplit: false,
    outDir: "../dist",
    rollupOptions: {
      output: {},
    },
  },
}));
