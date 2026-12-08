import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.dirname(fileURLToPath(import.meta.url));

export default defineConfig(({ mode }) => {
  const portable = mode === "portable";
  return {
    root,
    plugins: [react(), tailwindcss()],
    base: "/",
    publicDir: path.join(root, "public"),
    build: {
      outDir: portable
        ? path.resolve(root, "../.sparkos-portable-build")
        : path.resolve(root, "../public"),
      emptyOutDir: portable,
      sourcemap: portable ? false : true,
      manifest: portable ? false : true,
      assetsDir: "assets",
      assetsInlineLimit: portable ? Number.MAX_SAFE_INTEGER : 4096,
      cssCodeSplit: !portable,
      ...(portable ? { rollupOptions: { output: { inlineDynamicImports: true, format: "iife", name: "SparkOSPortable" } } } : {}),
    },
    server: { port: 5173, strictPort: true },
    preview: { port: 4173, strictPort: true },
  };
});
