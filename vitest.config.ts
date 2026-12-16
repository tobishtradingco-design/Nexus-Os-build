import { defineConfig } from 'vitest/config';
import path from 'node:path';

export default defineConfig({
  resolve: { alias: { '@': path.resolve(__dirname, 'src'), 'server-only': path.resolve(__dirname, 'tests/helpers/empty.ts') } },
  test: { environment: 'node', include: ['tests/**/*.test.ts'], clearMocks: true, coverage: { provider: 'v8', include: ['src/modules/**', 'src/lib/**', 'src/app/api/**'] } },
});

