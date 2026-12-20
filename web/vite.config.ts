import { defineConfig, type Plugin } from "vite";
import react from "@vitejs/plugin-react";
const server = "http://127.0.0.1:8080";
// Each build gets an id. The app compares it with /version.json to notice a newer deploy and update itself.
const BUILD = String(Date.now());
const version = (): Plugin => ({
  name: "version-json",
  generateBundle() {
    this.emitFile({ type: "asset", fileName: "version.json", source: JSON.stringify({ build: BUILD }) });
  },
});
export default defineConfig({
  plugins: [react(), version()],
  define: { __BUILD__: JSON.stringify(BUILD) },
  server: { proxy: { "/api": server, "/media": server } },
});
