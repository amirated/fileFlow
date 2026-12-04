import { defineConfig } from 'drizzle-kit';

// `npm run db:generate -w @fileflow/db -- --name <change>` diffs src/schema.ts
// against the last snapshot and writes the next SQL file to migrations/.
// Migrations are applied by src/migrate.ts, not by drizzle-kit migrate.
export default defineConfig({
  dialect: 'postgresql',
  schema: './src/schema.ts',
  out: './migrations',
  migrations: { prefix: 'index' },
  strict: true,
});
