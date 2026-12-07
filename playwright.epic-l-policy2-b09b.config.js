'use strict';

const { defineConfig } = require('@playwright/test');
const { randomUUID } = require('node:crypto');
const os = require('node:os');
const path = require('node:path');

const baseURL = 'http://127.0.0.1:4186';
const directory = path.join(os.tmpdir(), `rhino-b09b-browser-${randomUUID()}`);

module.exports = defineConfig({
  testDir: './tests',
  testMatch: ['epic-l-policy2-b09b.spec.js', 'epic-l-policy2-b09b-ux.spec.js'],
  workers: 1,
  outputDir: path.join(os.tmpdir(), `rhino-b09b-browser-results-${randomUUID()}`),
  timeout: 30_000,
  use: { baseURL, browserName: 'chromium', trace: 'off' },
  webServer: {
    command: `node scripts/start-epic-l-policy2-b09b.mjs --synthetic --port 4186 --data-dir "${directory}"`,
    url: `${baseURL}/health`,
    reuseExistingServer: false,
    timeout: 45_000,
    env: { NODE_ENV: 'test' },
  },
  reporter: [['list']],
});
