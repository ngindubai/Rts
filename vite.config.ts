import { defineConfig } from 'vite';

export default defineConfig({
  base: './',
  build: {
    target: 'es2022',
    chunkSizeWarningLimit: 2000,
  },
  test: {
    environment: 'node',
    include: ['tests/**/*.test.ts'],
    // The eight-lord stress test runs for minutes; see test:stress.
    exclude: ['node_modules/**'],
    // Simulation tests run whole seasons and whole wars headlessly, so
    // the default five seconds is far too short.
    testTimeout: 180000,
    hookTimeout: 180000,
  },
} as ReturnType<typeof defineConfig>);
