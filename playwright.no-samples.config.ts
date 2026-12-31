import { defineConfig } from "@playwright/test";

/** Builds and tests the site exactly as it will be once sample data is switched off. */
export default defineConfig({
  testDir: "./tests/no-samples",
  timeout: 180_000,
  forbidOnly: !!process.env.CI,
  reporter: [["line"]],
  use: { baseURL: "http://127.0.0.1:3100", screenshot: "only-on-failure" },
  webServer: {
    command: "npm run build && npm run start --workspace @tei/web -- --port 3100",
    env: { NEXT_PUBLIC_TEI_SAMPLE_DATA: "off" },
    url: "http://127.0.0.1:3100",
    timeout: 400_000,
  },
});
