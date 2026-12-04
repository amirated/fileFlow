import type { PgDatabase } from 'drizzle-orm/pg-core';
import { drizzle, type NodePgQueryResultHKT } from 'drizzle-orm/node-postgres';
import pg from 'pg';
import * as schema from './schema.js';

export interface DbOptions {
  connectionString: string;
  /** Pool size per process. Keep small: Neon's pooler fans out for us. */
  maxConnections?: number;
  /** Name shown in pg_stat_activity, handy when debugging. */
  applicationName?: string;
}

/** bigint columns hold byte sizes well under 2^53, so read them as numbers. */
pg.types.setTypeParser(pg.types.builtins.INT8, (value) => Number(value));

export function createPool(options: DbOptions): pg.Pool {
  return new pg.Pool({
    connectionString: options.connectionString,
    max: options.maxConnections ?? 3,
    idleTimeoutMillis: 10_000,
    connectionTimeoutMillis: 10_000,
    application_name: options.applicationName ?? 'fileflow',
  });
}

export type Schema = typeof schema;

/**
 * A database handle or an open transaction. Queries take either, so a
 * helper like `recordItemOutcome` can join its caller's transaction.
 */
export type Db = PgDatabase<NodePgQueryResultHKT, Schema>;

export function createDb(options: DbOptions): { db: Db; pool: pg.Pool } {
  const pool = createPool(options);
  const db = drizzle({ client: pool, schema });
  return { db, pool };
}
