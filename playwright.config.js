import { defineConfig } from '@playwright/test'
export default defineConfig({
  testDir: './tests',
  timeout: 15000,
  expect: { timeout: 3000 },
  reporter: 'list',
  use: { launchOptions: { executablePath: process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH } },
})
