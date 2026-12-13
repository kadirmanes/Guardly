import { defineConfig } from 'vitest/config';

// Firestore / Storage güvenlik kuralı testleri. Emulator içinde çalışır:
//   npm run test:rules
export default defineConfig({
  test: {
    include: ['tests/rules/**/*.test.ts'],
    environment: 'node',
    testTimeout: 20_000,
    hookTimeout: 60_000,
    fileParallelism: false,
  },
});
