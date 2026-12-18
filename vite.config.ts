import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";

export default defineConfig({
  plugins: [react()],
  build: {
    emptyOutDir: true,
    rollupOptions: {
      input: {
        panel: "panel.html",
        popup: "popup.html",
        newtab: "newtab.html",
        display: "display.html",
        "page-images": "page-images.html",
        canvas: "canvas.html",
        "save-link": "save-link.html",
        sticky: "sticky.html",
        background: "src/background.ts",
      },
      output: { entryFileNames: "[name].js" },
    },
  },
});
