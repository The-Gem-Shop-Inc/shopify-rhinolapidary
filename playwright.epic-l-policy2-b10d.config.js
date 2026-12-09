'use strict';

const { defineConfig } = require('@playwright/test');
const { join } = require('node:path');
const { tmpdir } = require('node:os');
const { randomUUID } = require('node:crypto');

module.exports = defineConfig({
  testDir: './tests', testMatch: 'epic-l-policy2-b10d.spec.js', workers: 1, timeout: 45_000,
  use: { browserName: 'chromium', trace: 'off' }, outputDir: join(tmpdir(), 'rhino-b10d-browser-' + randomUUID()),
});
