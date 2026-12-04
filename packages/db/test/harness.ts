import { randomBytes } from 'node:crypto';
import pg from 'pg';
import { createDb, migrate, type Db } from '../src/index.js';

export interface TestDb {
  db: Db;
  pool: pg.Pool;
  database: string;
  close(): Promise<void>;
}

export function testDatabaseUrl(): string {
  const url = process.env['TEST_DATABASE_URL'];
  if (!url) {
    throw new Error(
      'TEST_DATABASE_URL is not set. Start Postgres with `docker compose up -d postgres` and run ' +
        '`npm run test:integration` (it sets the URL for the compose database).',
    );
  }
  return url;
}

async function admin<T>(fn: (client: pg.Client) => Promise<T>): Promise<T> {
  const client = new pg.Client({ connectionString: testDatabaseUrl() });
  await client.connect();
  try {
    return await fn(client);
  } finally {
    await client.end();
  }
}

/**
 * A freshly migrated, private database per test file, so integration tests
 * can run in parallel and never see each other's rows. (drizzle-kit
 * migrations name the `public` schema, so a schema per file won't do.)
 */
export async function createTestDb(): Promise<TestDb> {
  const database = `t_${randomBytes(6).toString('hex')}`;
  await admin((c) => c.query(`CREATE DATABASE ${database}`));

  const url = new URL(testDatabaseUrl());
  url.pathname = `/${database}`;
  const { db, pool } = createDb({ connectionString: url.toString(), maxConnections: 12 });
  await migrate(pool);
  return {
    db,
    pool,
    database,
    async close() {
      await pool.end();
      await admin((c) => c.query(`DROP DATABASE ${database} WITH (FORCE)`));
    },
  };
}
