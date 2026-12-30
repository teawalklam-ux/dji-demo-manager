import { defineConfig } from '@playwright/test'
import config from './playwright.config'

export default defineConfig({
  ...config,
  testMatch: /(?:responsive|documents)\.spec\.ts/,
  use: { ...config.use, browserName:'webkit', hasTouch:true, launchOptions:{} },
})
