import { defineConfig, devices } from '@playwright/test';

const liveBase = 'http://localhost:5174';

export default defineConfig({
  testDir: './tests/e2e',
  fullyParallel: true,
  forbidOnly: !!process.env.CI,
  retries: process.env.CI ? 2 : 0,
  reporter: 'list',
  use: {
    baseURL: process.env.PLAYWRIGHT_BASE_URL ?? 'http://localhost:5173',
    trace: 'on-first-retry',
  },
  projects: [
    {
      name: 'chromium',
      testIgnore: /linkClicksLive\.spec\.ts/,
      use: { ...devices['Desktop Chrome'] },
    },
    {
      name: 'link-clicks-live',
      testMatch: /linkClicksLive\.spec\.ts/,
      use: { ...devices['Desktop Chrome'], baseURL: liveBase },
    },
  ],
  webServer: process.env.PLAYWRIGHT_BASE_URL
    ? undefined
    : [
        {
          command: 'npm run dev',
          url: 'http://localhost:5173',
          reuseExistingServer: !process.env.CI,
          timeout: 120_000,
          env: {
            ...process.env,
            VITE_ADMIN_OFFLINE: '1',
          },
        },
        {
          command: 'npx vite --port 5174 --strictPort',
          url: liveBase,
          reuseExistingServer: !process.env.CI,
          timeout: 120_000,
          env: {
            ...process.env,
            VITE_ADMIN_OFFLINE: '',
            VITE_NEON_URL: 'https://ep-e2e.aws.neon.tech/neondb',
            VITE_SUBMIT_URL: `${liveBase}/e2e-submit`,
          },
        },
      ],
});
