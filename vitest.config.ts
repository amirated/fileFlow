import { defineConfig } from 'vitest/config';

// Resolve workspace packages to their TypeScript source in tests, so tests
// never depend on a stale build. Production uses the compiled dist output.
const sourceCondition = '@fileflow/source';

export default defineConfig({
  resolve: { conditions: [sourceCondition, 'node', 'import', 'default'] },
  ssr: { resolve: { conditions: [sourceCondition, 'node', 'import', 'default'] } },
  test: {
    include: ['packages/*/test/**/*.test.ts', 'apps/*/test/**/*.test.ts'],
    environment: 'node',
    restoreMocks: true,
  },
});
