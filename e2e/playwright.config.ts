import { defineConfig } from '@playwright/test'

export default defineConfig({
  testDir: '.',
  timeout: 240_000,
  expect: { timeout: 15_000 },
  fullyParallel: true,
  workers: 4,
  reporter: 'list',
  use: {
    baseURL: 'http://localhost:5173',
    locale: 'ru-RU',
    // На своём компьютере берём установленный Chrome, в CI ставится Chromium из Playwright.
    ...(process.env.CI ? {} : { channel: 'chrome' }),
  },
  webServer: {
    command: 'pnpm dev',
    cwd: '..',
    url: 'http://localhost:5173',
    reuseExistingServer: true,
  },
})
