'use strict';

const { defineConfig } = require('@playwright/test');
const { randomUUID } = require('node:crypto');
const { join } = require('node:path');
const { tmpdir } = require('node:os');
const baseURL = 'http://127.0.0.1:4195';
const directory = join(tmpdir(), 'rhino-b10a-browser-' + randomUUID());

module.exports = defineConfig({
  testDir: './tests', testMatch: 'epic-l-policy2-b10a.spec.js', workers: 1, timeout: 45_000,
  outputDir: join(tmpdir(), 'rhino-b10a-browser-results-' + randomUUID()),
  use: { baseURL, browserName: 'chromium', trace: 'off' },
  webServer: {
    command: 'node scripts/start-epic-l-policy2-b09b.mjs --synthetic --responsibilities --scoped-proof --notifications --port 4195 --data-dir "' + directory + '"',
    url: baseURL + '/health', reuseExistingServer: false, timeout: 60_000, env: { NODE_ENV: 'test' },
  },
  reporter: [['list']],
});
