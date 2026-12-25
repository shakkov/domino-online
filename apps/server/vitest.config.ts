import { defineConfig } from 'vitest/config'

export default defineConfig({
  // У каждого файла свой сервер с пулом до 20 соединений, а база принимает 100.
  test: { include: ['test/**/*.test.ts'], testTimeout: 20_000, hookTimeout: 20_000, maxWorkers: 4 },
})
