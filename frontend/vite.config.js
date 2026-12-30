import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";
import basicSsl from "@vitejs/plugin-basic-ssl";

export default defineConfig({
  define: {
    __APP_VERSION__: JSON.stringify(process.env.RAILDIP_VERSION_NAME || "1.0.0"),
  },
  plugins: [
    react(),
    tailwindcss(),
    basicSsl(),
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