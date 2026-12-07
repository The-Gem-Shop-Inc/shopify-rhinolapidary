'use strict';

const { defineConfig } = require('@playwright/test');
const base = require('./playwright.epic-l-policy2-b08b3.config');

module.exports = defineConfig({
  ...base,
  testMatch: 'epic-l-policy2-b08b3e-turnstile-dummy.spec.js',
  use: { ...base.use, trace: 'off' },
});
