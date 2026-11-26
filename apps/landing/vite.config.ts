import { resolve } from "node:path";
import tailwindcss from "@tailwindcss/vite";
import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";

export default defineConfig({
  plugins: [react(), tailwindcss()],
  build: {
    rollupOptions: {
      // The landing page, and the live editor demo it embeds.
      input: {
        main: resolve(import.meta.dirname, "index.html"),
        try: resolve(import.meta.dirname, "try/index.html"),
      },
    },
  },
});
