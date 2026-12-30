import {expect, test as base} from '@playwright/test'
import type {Page} from '@playwright/test'

import {PROJECT_ID, TOKEN} from './env.ts'

// What a Studio logs when Sanity's own services (versions, presence, fonts) do not answer.
const OFFLINE = [/Failed to load resource/, /WebSocket connection to/, /Failed to fetch version for package/, /EventSource's response/]

/** `page` arrives signed in, and a console error fails the test unless `allowedConsoleErrors` names it. */
export const test = base.extend<{allowedConsoleErrors: RegExp[]}>({
  allowedConsoleErrors: [[], {option: true}],
  page: async ({page, allowedConsoleErrors}, use) => {
    await page.addInitScript(
      ([key, value]) => window.localStorage.setItem(key!, value!),
      [`__studio_auth_token_${PROJECT_ID}`, JSON.stringify({token: TOKEN, time: new Date().toISOString()})],
    )
    const errors: string[] = []
    page.on('pageerror', (error) => errors.push(error.stack ?? error.message))
    page.on('console', (message) => {
      if (message.type() === 'error') errors.push(message.text())
    })
    await use(page)
    const unexpected = errors.filter((text) => ![...OFFLINE, ...allowedConsoleErrors].some((pattern) => pattern.test(text)))
    expect(unexpected, 'console errors').toEqual([])
  },
})

export {expect}

export const openStudio = (page: Page, path = '/') => page.goto(path)
