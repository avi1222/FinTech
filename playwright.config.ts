import { defineConfig } from '@playwright/test';

export default defineConfig({
  testDir: './e2e',
  timeout: 120_000,
  fullyParallel: false,
  workers: 1,
  use: {
    baseURL: 'http://127.0.0.1:4105',
    headless: true,
    viewport: { width: 1440, height: 900 },
  },
  webServer: {
    command: 'node server/dist/index.js',
    url: 'http://127.0.0.1:4105/api/health',
    reuseExistingServer: false,
    timeout: 60_000,
    env: {
      PORT: '4105',
      NODE_ENV: 'production',
      PUBLIC_BASE_URL: 'http://127.0.0.1:4105',
    },
  },
});
