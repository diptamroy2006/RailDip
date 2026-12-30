import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";
import basicSsl from "@vitejs/plugin-basic-ssl";
import { VitePWA } from "vite-plugin-pwa";

export default defineConfig({
  define: {
    __APP_VERSION__: JSON.stringify(process.env.RAILDIP_VERSION_NAME || "1.0.0"),
  },
  plugins: [
    react(),
    tailwindcss(),
    basicSsl(),
    VitePWA({
      registerType: "autoUpdate",
      includeAssets: ["favicon.svg", "icons/icon-192.png", "icons/icon-512.png"],
      manifest: {
        name: "RailDip — Indian Railways Helper",
        short_name: "RailDip",
        description: "Indian Railways planner, PNR & live tracker",
        theme_color: "#7A1B2F",
        background_color: "#FAF5EE",
        display: "standalone",
        orientation: "portrait",
        start_url: "/",
        icons: [
          { src: "/icons/icon-192.png", sizes: "192x192", type: "image/png" },
          { src: "/icons/icon-512.png", sizes: "512x512", type: "image/png", purpose: "any maskable" },
        ],
      },
      workbox: {
        globPatterns: ["**/*.{js,css,html,ico,png,jpg,svg,json}"],
        runtimeCaching: [],
      },
    }),
  ],
  build: {
    sourcemap: false,
  },
  server: {
    https: true,
    proxy: {
      "/api": "http://127.0.0.1:8000",
    },
  },
  preview: {
    port: 5173,
    https: true,
    proxy: {
      "/api": "http://127.0.0.1:8000",
    },
  },
});