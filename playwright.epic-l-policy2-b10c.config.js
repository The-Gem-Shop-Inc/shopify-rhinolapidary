'use strict';

const { defineConfig } = require('@playwright/test');
const { randomUUID } = require('node:crypto');
const { join } = require('node:path');
const { tmpdir } = require('node:os');

module.exports = defineConfig({
  testDir: './tests', testMatch: 'epic-l-policy2-b10c.spec.js', workers: 1, timeout: 45_000,
  use: { browserName: 'chromium', trace: 'off' },
  outputDir: join(tmpdir(), 'rhino-b10c-browser-' + randomUUID()),
});
