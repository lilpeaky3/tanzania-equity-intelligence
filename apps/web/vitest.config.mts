import { fileURLToPath } from "node:url";

import { defineConfig } from "vitest/config";

// Mirrors the "@/*" path alias in tsconfig.json so modules that import it at runtime can be tested.
export default defineConfig({
  resolve: {
    alias: { "@": fileURLToPath(new URL("./src", import.meta.url)) },
  },
  test: { setupFiles: ["./vitest.setup.ts"] },
});
