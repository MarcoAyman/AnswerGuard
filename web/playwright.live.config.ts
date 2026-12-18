import { defineConfig } from '@playwright/test';

/** make web-live-check: opt-in, never in CI. Drives the real console served by `make dashboard` (start it first)
 * and asks one real question on local Ollama, so it needs the local models and a minute or two of GPU. */
export default defineConfig({
  testDir: 'e2e-live',
  outputDir: 'e2e/.results-live',
  timeout: 15 * 60_000,
  workers: 1,
  reporter: [['list']],
  use: {
    baseURL: process.env.ANSWERGUARD_URL ?? 'http://127.0.0.1:8502/',
    trace: 'retain-on-failure',
    launchOptions: { args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] },
  },
  projects: [{ name: 'desktop', use: { browserName: 'chromium', viewport: { width: 1440, height: 900 } } }],
});
