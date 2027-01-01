import { defineConfig, devices } from "@playwright/test";

/** See https://playwright.dev/docs/test-configuration. */
export default defineConfig({
  testDir: "./tests/e2e",
  fullyParallel: true,
  /* Fail the CI build if a test.only was left in the source. */
  forbidOnly: !!process.env.CI,
  retries: process.env.CI ? 2 : 0,
  workers: process.env.CI ? 1 : undefined,
  reporter: "html",
  /* Shared by all the projects below. */
  use: {
    baseURL: "http://localhost:3000",
    trace: "on-first-retry",
  },

  projects: [
    {
      name: "chromium",
      use: { ...devices["Desktop Chrome"] },
    },

    {
      name: "firefox",
      use: { ...devices["Desktop Firefox"] },
    },

    {
      name: "webkit",
      use: { ...devices["Desktop Safari"] },
    },
  ],

  webServer:
    process.env.CI &&
    process.env.GITHUB_WORKFLOW !== "Build and Push Container Image"
      ? {
          command: "pnpm start",
          env: {
            DATABASE_URL: "file:/tmp/briefing-officer-test.sqlite",
            NODE_ENV: "test",
            AUTH_SECRET: generateRandomAlphanumeric(32),
            BACKGROUND_WORKER_DISABLED: "true",
          },
          url: "http://localhost:3000",
          reuseExistingServer: !process.env.CI,
        }
      : undefined,
});

function generateRandomAlphanumeric(length: number): string {
  return Array.from(
    { length },
    () =>
      "0123456789abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ"[
        Math.floor(Math.random() * 62)
      ],
  ).join("");
}
