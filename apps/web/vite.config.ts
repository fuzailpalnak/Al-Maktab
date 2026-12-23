import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";

// The app calls /v1 on its own address; here, and in nginx.conf, that is passed on to the API.
const api = process.env.ALMAKTAB_WEB_API ?? "http://127.0.0.1:4000";
const proxy = { "/v1": api };

export default defineConfig({
  plugins: [react()],
  server: { port: 5173, proxy },
  preview: { port: 5173, proxy },
});
