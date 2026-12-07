'use strict';

const { defineConfig } = require('@playwright/test');
const { randomUUID } = require('node:crypto');
const os = require('node:os');
const path = require('node:path');

const baseURL = 'http://127.0.0.1:4183';
const directory = path.join(os.tmpdir(), `rhino-b09a-browser-${randomUUID()}`);

module.exports = defineConfig({
  testDir: './tests',
  testMatch: 'epic-l-policy2-b09a.spec.js',
  workers: 1,
  retries: 0,
  timeout: 30_000,
  use: { baseURL, browserName: 'chromium', trace: 'off' },
  webServer: {
    command: `node server/epic-l-policy2-staff/server.js --synthetic --port 4183 --data-dir "${directory}"`,
    url: `${baseURL}/health`,
    reuseExistingServer: false,
    timeout: 30_000,
    env: { NODE_ENV: 'test' },
  },
  reporter: [['list']],
});
