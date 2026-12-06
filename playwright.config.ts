import process from 'node:process';
import { API_VERSION } from '@myronsi/messenger-api';
import { defineConfig } from '@playwright/test';

const DEFAULT_API_URL = 'http://localhost:8000/api/v2';
process.env.GO_API_TESTS ??= '1';
const APP_URL = 'http://localhost:5173';

const trimTrailingSlashes = (value: string) => {
  let end = value.length;
  while (end > 0 && value[end - 1] === '/') end -= 1;
  return value.slice(0, end);
};

const toWebSocketUrl = (value: string) => {
  const url = new URL(value);
  url.protocol = url.protocol === 'https:' ? 'wss:' : 'ws:';
  return trimTrailingSlashes(url.toString());
};

const apiUrl = trimTrailingSlashes(
  process.env.E2E_API_URL ?? process.env.VITE_API_URL ?? process.env.VITE_BASE_URL ?? DEFAULT_API_URL
);

const webSocketUrl = trimTrailingSlashes(
  process.env.E2E_API_URL
    ? toWebSocketUrl(process.env.E2E_API_URL)
    : process.env.VITE_WS_URL ?? toWebSocketUrl(apiUrl)
);

// Give API tests the same resolved backend URL as the browser.
process.env.E2E_API_URL = apiUrl;

const clientApiVersion = process.env.E2E_CLIENT_API_VERSION
  ?? process.env.VITE_CLIENT_API_VERSION
  ?? API_VERSION;

export default defineConfig({
  testDir: './e2e/smoke',
  fullyParallel: false,
  globalTimeout: 270_000,
  timeout: 60_000,
  outputDir: 'test-results',
  reporter: [
    ['list'],
    ['html', { open: 'never', outputFolder: 'playwright-report' }],
  ],
  retries: 0,
  workers: process.env.CI ? 1 : undefined,
  expect: {
    timeout: 10_000,
  },
  use: {
    baseURL: APP_URL,
    serviceWorkers: 'block',
    trace: 'retain-on-failure',
    viewport: { width: 1440, height: 960 },
  },
  webServer: {
    command: 'node node_modules/vite/bin/vite.js --host 127.0.0.1 --port 5173 --strictPort',
    port: 5173,
    reuseExistingServer: !process.env.CI,
    timeout: 120_000,
    env: {
      ...process.env,
      VITE_API_URL: apiUrl,
      VITE_WS_URL: webSocketUrl,
      VITE_CLIENT_API_VERSION: clientApiVersion,
      VITE_E2EE: process.env.VITE_E2EE ?? 'false',
    },
  },
});
