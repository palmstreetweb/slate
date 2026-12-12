import { defineConfig, devices } from '@playwright/test';

/**
 * Event readiness suite (tests/e2e/event.spec.ts): one published form, walked
 * end to end on the phones, tablets and desktops a crowd brings.
 *
 *   EVENT_SLUG=86787176 npx playwright test -c playwright.event.config.ts
 *
 * Against production: add PLAYWRIGHT_BASE_URL=https://slateforms.vercel.app.
 * Submits are intercepted unless EVENT_REAL_SUBMIT=1 (see the spec).
 */
export default defineConfig({
  testDir: './tests/e2e',
  testMatch: 'event.spec.ts',
  fullyParallel: true,
  retries: 0,
  reporter: 'list',
  timeout: 90_000,
  use: {
    baseURL: process.env.PLAYWRIGHT_BASE_URL ?? 'http://localhost:5173',
    trace: 'retain-on-failure',
    screenshot: 'only-on-failure',
  },
  projects: [
    { name: 'iphone-se', use: { ...devices['iPhone SE (3rd gen)'] } },
    { name: 'iphone-15', use: { ...devices['iPhone 15'] } },
    { name: 'iphone-15-pro-max', use: { ...devices['iPhone 15 Pro Max'] } },
    { name: 'galaxy-s8', use: { ...devices['Galaxy S8'] } },
    { name: 'pixel-7', use: { ...devices['Pixel 7'] } },
    { name: 'ipad-mini', use: { ...devices['iPad Mini'] } },
    { name: 'desktop-chrome', use: { ...devices['Desktop Chrome'] } },
    { name: 'desktop-safari', use: { ...devices['Desktop Safari'] } },
  ],
  webServer: process.env.PLAYWRIGHT_BASE_URL
    ? undefined
    : {
        command: 'npm run dev',
        url: 'http://localhost:5173',
        reuseExistingServer: true,
        timeout: 120_000,
      },
});
