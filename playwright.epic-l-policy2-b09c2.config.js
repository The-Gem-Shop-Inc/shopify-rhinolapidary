'use strict';

const { defineConfig } = require('@playwright/test');
const { randomUUID } = require('node:crypto');
const path = require('node:path');
const os = require('node:os');

const directory = path.join(os.tmpdir(), 'rhino-b09c2-browser-' + randomUUID());
const baseURL = 'http://127.0.0.1:4191';

module.exports = defineConfig({
  testDir: './tests',
  testMatch: 'epic-l-policy2-b09c2.spec.js',
  workers: 1,
  timeout: 30_000,
  outputDir: path.join(os.tmpdir(), 'rhino-b09c2-browser-results-' + randomUUID()),
  use: { baseURL, browserName: 'chromium', trace: 'off' },
  webServer: {
    command: 'node scripts/start-epic-l-policy2-b09b.mjs --synthetic --responsibilities --scoped-proof --port 4191 --data-dir "' + directory + '"',
    url: baseURL + '/health', reuseExistingServer: false, timeout: 45_000, env: { NODE_ENV: 'test' },
  },
  reporter: [['list']],
});
