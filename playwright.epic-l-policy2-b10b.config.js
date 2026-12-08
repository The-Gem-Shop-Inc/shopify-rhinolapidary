'use strict';

const { defineConfig } = require('@playwright/test');
const { randomUUID } = require('node:crypto');
const { join } = require('node:path');
const { tmpdir } = require('node:os');

module.exports = defineConfig({
  testDir: './tests', testMatch: 'epic-l-policy2-b10b.spec.js', workers: 1, timeout: 45_000,
  outputDir: join(tmpdir(), 'rhino-b10b-browser-results-' + randomUUID()),
  use: { browserName: 'chromium', trace: 'off' },
  reporter: [['list']],
});
