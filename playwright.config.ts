import {defineConfig, devices} from '@playwright/test'

import {API_HOST} from './test/studio/env.ts'

const launchOptions = {executablePath: process.env.CHROMIUM}

export default defineConfig({
  testDir: 'test/studio',
  fullyParallel: true,
  timeout: 60_000,
  expect: {timeout: 10_000},
  forbidOnly: !!process.env.CI,
  retries: process.env.CI ? 1 : 0,
  workers: process.env.CI ? 4 : undefined,
  reporter: [['list']],
  use: {baseURL: API_HOST, trace: 'retain-on-failure'},
  webServer: {command: 'node test/studio/server.ts', url: API_HOST, reuseExistingServer: !process.env.CI, timeout: 120_000},
  projects: [
    {name: 'desktop', use: {...devices['Desktop Chrome'], viewport: {width: 1440, height: 900}, launchOptions}},
    // A touch screen of the size of a phone, on the engine the clipboard and the drags are tested with.
    {name: 'phone', grep: /@mobile/, use: {...devices['iPhone 15'], defaultBrowserType: 'chromium', launchOptions}},
  ],
})
