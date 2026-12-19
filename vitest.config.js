const { defineConfig } = require('vitest/config');

module.exports = defineConfig({
  test: {
    globals: true,
    environment: 'node',
    include: ['tests/**/*.test.ts', 'tests/**/*.test.js'],
    exclude: ['**/node_modules/**', '**/dist/**', '**/*.spec.ts'],
    typecheck: false,
  },
});