const { defineConfig } = require('@playwright/test');
module.exports = defineConfig({ testMatch: 'epic-l-policy2-b11a.spec.js', testDir: './tests', workers: 1,
  timeout: 90000, use: { browserName: 'chromium', headless: true, viewport: { width: 1140, height: 800 } } });
