const { defineConfig } = require('vitest/config');
module.exports = defineConfig({ test: { globals: true, include: ['tests/unit/**/*.test.js'], environment: 'node' } });
