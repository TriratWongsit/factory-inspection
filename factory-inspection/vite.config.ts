import { defineConfig } from "vitest/config";
import react from "@vitejs/plugin-react";
import hosting from "./firebase.json";
import tailwindcss from "@tailwindcss/vite";
const hostingHeaders = hosting.hosting as {
  headers?: { headers: { key: string; value: string }[] }[];
};
export default defineConfig({
  plugins: [react(), tailwindcss()],
  preview: {
    headers: Object.fromEntries(
      (hostingHeaders.headers?.[0]?.headers ?? []).map((h) => [h.key, h.value]),
    ),
  },
  test: { include: ["tests/**/*.test.ts"] },
  build: { chunkSizeWarningLimit: 1100 },
});
