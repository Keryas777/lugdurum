const { defineConfig, devices } = require("@playwright/test");

module.exports = defineConfig({
  testDir: "./tests/e2e",
  testMatch: "v3-preprod-package.spec.cjs",
  timeout: 30_000,
  expect: { timeout: 8_000 },
  fullyParallel: false,
  workers: 1,
  reporter: "line",
  use: {
    baseURL: "http://127.0.0.1:4174/",
    serviceWorkers: "allow",
    trace: "retain-on-failure"
  },
  projects: [
    { name: "webkit-iphone", use: { ...devices["iPhone 14"], browserName: "webkit" } },
    { name: "chromium-android", use: { ...devices["Pixel 7"], browserName: "chromium" } },
    { name: "chromium-desktop", use: { browserName: "chromium", viewport: { width: 1440, height: 1000 } } }
  ],
  webServer: {
    command: "PLAYWRIGHT_ROOT=dist/v3-preprod PLAYWRIGHT_PORT=4174 node tests/e2e/server.cjs",
    url: "http://127.0.0.1:4174/index.html",
    reuseExistingServer: !process.env.CI,
    timeout: 30_000
  },
  outputDir: "test-results/v3-preprod-package"
});
