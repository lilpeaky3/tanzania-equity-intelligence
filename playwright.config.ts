import { defineConfig } from "@playwright/test";

const isCI = !!process.env.CI;

export default defineConfig({
  testDir: "./tests/e2e",
  timeout: 30_000,
  fullyParallel: false,
  forbidOnly: isCI,
  reporter: [["line"]],
  use: {
    baseURL: "http://127.0.0.1:3000",
    trace: "retain-on-failure",
    screenshot: "only-on-failure",
  },
  webServer: {
    command: isCI
      ? "npm run build && npm run start --workspace @tei/web"
      : "npm run dev --workspace @tei/web",
    url: "http://127.0.0.1:3000",
    reuseExistingServer: !isCI,
    timeout: isCI ? 300_000 : 120_000,
  },
});
