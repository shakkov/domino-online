import { defineConfig } from '@playwright/test'

const url = process.env.E2E_URL ?? 'http://localhost:5173'

export default defineConfig({
  testDir: '.',
  timeout: 240_000,
  expect: { timeout: 15_000 },
  fullyParallel: true,
  workers: 4,
  reporter: 'list',
  use: {
    baseURL: url,
    locale: 'ru-RU',
    // На своём компьютере берём установленный Chrome, в CI ставится Chromium из Playwright.
    ...(process.env.CI ? {} : { channel: 'chrome' }),
  },
  webServer: {
    command: 'pnpm dev',
    cwd: '..',
    url,
    reuseExistingServer: true,
  },
})
