import { defineConfig } from '@playwright/test'

const baseURL = 'http://127.0.0.1:4178/dji-demo-manager/'
export default defineConfig({
  testDir: 'e2e',
  timeout: 15000,
  expect: { timeout: 8000 },
  workers: 1,
  forbidOnly: !!process.env.CI,
  reporter: 'line',
  use: {
    baseURL,
    browserName: 'chromium',
    launchOptions: process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE
      ? { executablePath: process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE }
      : undefined,
  },
  webServer: {
    command: 'npm run dev -- --host 127.0.0.1 --port 4178 --strictPort',
    url: baseURL + 'e2e/scanner.html',
    reuseExistingServer: false,
    timeout: 30000,
    env: { VITE_SUPABASE_URL: 'https://db.example.invalid', VITE_SUPABASE_ANON_KEY: 'replace-optics-only' },
  },
})
