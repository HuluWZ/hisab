import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";

// `netlify dev` serves the functions on :8888; the proxy lets `npm run web:dev` talk to them.
export default defineConfig({
  plugins: [react()],
  server: { proxy: { "/api": "http://localhost:8888" } },
});
