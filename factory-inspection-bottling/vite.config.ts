import { defineConfig } from "vitest/config";
import react from "@vitejs/plugin-react";
import hosting from "./firebase.json";
import tailwindcss from "@tailwindcss/vite";
import { fileURLToPath } from "node:url";
import { formCatalog } from "./scripts/form-catalog";
const hostingHeaders = hosting.hosting as {
  headers?: { headers: { key: string; value: string }[] }[];
};
export default defineConfig({
  plugins: [
    react(),
    tailwindcss(),
    formCatalog(
      fileURLToPath(new URL("./source-forms/ma07-2568", import.meta.url)),
    ),
  ],
  preview: {
    headers: Object.fromEntries(
      (hostingHeaders.headers?.[0]?.headers ?? []).map((h) => [h.key, h.value]),
    ),
  },
  test: { include: ["tests/**/*.test.ts"] },
  build: { chunkSizeWarningLimit: 1100 },
});
