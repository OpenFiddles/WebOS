import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";

export default defineConfig({
  plugins: [react()],
  base: "/desktop/",
  build: {
    outDir: "../../public/desktop",
    emptyOutDir: true,
    sourcemap: true,
    manifest: "manifest.json",
    assetsDir: "assets",
  },
  server: {
    port: 5173,
    strictPort: true,
  },
});
