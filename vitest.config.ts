import { defineConfig } from 'vitest/config'
import { resolve } from 'node:path'

export default defineConfig({
  resolve: {
    alias: {
      'momai:sdk': resolve(__dirname, 'src/sdk-mock.ts'),
    },
  },
  test: {
    environment: 'jsdom',
    coverage: {
      provider: 'v8',
      reporter: ['text', 'html', 'lcov'],
      include: ['src/**/*.{ts,tsx}', 'lib/**/*.ts', 'runtime.ts', 'storage-ipc.ts'],
      exclude: ['**/*.d.ts', 'src/sdk-mock.ts', 'tests/**', 'scripts/**', 'dist/**', 'coverage/**'],
    },
  },
})
