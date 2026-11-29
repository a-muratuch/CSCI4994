import { defineConfig } from "@playwright/test";
export default defineConfig({
  testDir: "./tests/e2e",
  workers: 1,
  timeout: 180000,
  expect: { timeout: 20000 },
  use: {
    baseURL: "http://localhost:3100",
    trace: "retain-on-failure",
    // Full Chromium in new headless mode, not the headless shell: on CI the
    // shell could stop producing animation frames on an idle page, so React
    // never revealed streamed sections and left a hidden duplicate behind.
    channel: "chromium",
  },
  webServer: {
    command: "node scripts/e2e-server.mjs",
    url: "http://localhost:3100",
    reuseExistingServer: false,
    stdout: "pipe",
    // A production build of the isolated copy can take over four minutes.
    timeout: 420000,
  },
});
