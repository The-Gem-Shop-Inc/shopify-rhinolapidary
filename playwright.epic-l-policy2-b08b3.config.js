'use strict';

const { defineConfig } = require('@playwright/test');
const os = require('node:os');
const path = require('node:path');

const persistPath = path.join(os.tmpdir(), `rhino-b08b3-playwright-${process.pid}`);

module.exports = defineConfig({
  testDir: './tests',
  testMatch: 'epic-l-policy2-b08b3-hosted-boundaries.spec.js',
  fullyParallel: false,
  workers: 1,
  retries: 0,
  timeout: 45_000,
  use: {
    baseURL: 'http://127.0.0.1:8795',
    browserName: 'chromium',
    headless: true,
    trace: 'retain-on-failure',
  },
  webServer: {
    command: `node scripts/start-epic-l-policy2-b08b2-demo.js --port 8795 --persist "${persistPath}"`,
    url: 'http://127.0.0.1:8795/health',
    reuseExistingServer: false,
    timeout: 30_000,
  },
  reporter: [['list']],
});
