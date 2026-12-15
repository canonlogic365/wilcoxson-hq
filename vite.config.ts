import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import { VitePWA } from "vite-plugin-pwa";

const pages = process.env.GITHUB_PAGES === "true";
const base = pages ? "/wilcoxson-hq/" : "/";

export default defineConfig({
  base,
  plugins: [
    react(),
    !process.env.VITEST &&
      VitePWA({
        strategies: "injectManifest",
        srcDir: "src",
        filename: "sw.js",
        registerType: "autoUpdate",
        injectRegister: "auto",
        includeAssets: ["icons/favicon-32.png", "icons/apple-touch-icon.png", "icons/icon-192.png", "icons/icon-512.png"],
        manifest: {
          name: "Wilcoxson HQ",
          short_name: "HQ",
          description: "The Wilcoxson family porch.",
          theme_color: "#241738",
          background_color: "#241738",
          display: "standalone",
          start_url: base,
          scope: base,
          icons: [
            { src: "icons/icon-192.png", sizes: "192x192", type: "image/png" },
            { src: "icons/icon-512.png", sizes: "512x512", type: "image/png", purpose: "any maskable" },
          ],
        },
        injectManifest: {
          globPatterns: ["**/*.{js,css,html,svg,png,ico,webmanifest}"],
          globIgnores: ["**/config.js"],
        },
        devOptions: { enabled: false },
      }),
  ].filter(Boolean),
});
