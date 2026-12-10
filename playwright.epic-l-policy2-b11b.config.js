const { defineConfig } = require('@playwright/test');
module.exports = defineConfig({ testMatch:'epic-l-policy2-b11b.spec.js',testDir:'./tests',workers:1,timeout:120000,
  use:{browserName:'chromium',headless:true,viewport:{width:1140,height:800}} });
