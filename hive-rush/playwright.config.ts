// E2E against the production build (vite preview). Browser projects are included only if that
// browser is installed (CI installs all three: Chromium, Firefox, WebKit ~ iPhone Safari).
import { defineConfig, devices } from '@playwright/test';
import fs from 'node:fs';

const root = process.env.PLAYWRIGHT_BROWSERS_PATH || `${process.env.HOME}/.cache/ms-playwright`;
const has = (name: string): boolean => {
  try {
    return fs.readdirSync(root).some((d) => d.startsWith(`${name}-`));
  } catch {
    return false;
  }
};
const projects = [
  { name: 'chromium', use: { ...devices['Desktop Chrome'] } },
  { name: 'firefox', use: { ...devices['Desktop Firefox'] } },
  { name: 'webkit', use: { ...devices['Desktop Safari'] } },
].filter((p) => has(p.name));
if (projects.length < 3) console.warn(`[e2e] browsers available: ${projects.map((p) => p.name).join(', ')}`);

const PORT = Number(process.env.HIVE_PORT) || 4317;

export default defineConfig({
  testDir: 'tests/e2e',
  timeout: 90_000,
  workers: 1,
  retries: process.env.CI ? 1 : 0,
  reporter: process.env.CI ? [['list'], ['github']] : [['list']],
  use: { baseURL: `http://127.0.0.1:${PORT}`, trace: 'off' },
  projects,
  webServer: {
    command: `npx vite preview --host 127.0.0.1 --port ${PORT} --strictPort`,
    url: `http://127.0.0.1:${PORT}`,
    reuseExistingServer: !process.env.CI,
    timeout: 60_000,
  },
});
