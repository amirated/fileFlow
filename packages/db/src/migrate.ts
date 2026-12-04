import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import type pg from 'pg';

/**
 * drizzle-kit output (`npm run db:generate`). Shipped next to src/ and
 * dist/, so this resolves from either.
 */
export const MIGRATIONS_DIR = fileURLToPath(new URL('../migrations/', import.meta.url));

/** Arbitrary constant so concurrent migrators (two deploys) serialise. */
const ADVISORY_LOCK_KEY = 7_204_311;

export interface MigrationResult {
  applied: string[];
  skipped: string[];
}

interface Journal {
  dialect: string;
  entries: { idx: number; tag: string }[];
}

/** Migration file names in the order drizzle-kit's journal lists them. */
async function migrationFiles(dir: string): Promise<string[]> {
  const journal = JSON.parse(await readFile(join(dir, 'meta', '_journal.json'), 'utf8')) as Journal;
  if (journal.dialect !== 'postgresql') {
    throw new Error(`Unexpected migrations dialect: ${journal.dialect}`);
  }
  return [...journal.entries].sort((a, b) => a.idx - b.idx).map((e) => `${e.tag}.sql`);
}

/**
 * Applies pending drizzle-kit migrations in journal order, each in its own
 * transaction, recording a checksum. A changed checksum on an applied
 * migration aborts: edit-in-place of shipped migrations is a bug.
 *
 * We run these ourselves rather than with drizzle's migrator to keep the
 * advisory lock (two deploys migrating at once) and the checksum check.
 */
export async function migrate(
  pool: pg.Pool,
  dir: string = MIGRATIONS_DIR,
): Promise<MigrationResult> {
  const files = await migrationFiles(dir);
  const client = await pool.connect();
  try {
    await client.query('SELECT pg_advisory_lock($1)', [ADVISORY_LOCK_KEY]);
    await client.query(`CREATE TABLE IF NOT EXISTS schema_migrations (
      name text PRIMARY KEY,
      checksum text NOT NULL,
      applied_at timestamptz NOT NULL DEFAULT now()
    )`);
    const { rows } = await client.query<{ name: string; checksum: string }>(
      'SELECT name, checksum FROM schema_migrations',
    );
    const done = new Map(rows.map((r) => [r.name, r.checksum]));

    const result: MigrationResult = { applied: [], skipped: [] };
    for (const file of files) {
      const sql = await readFile(join(dir, file), 'utf8');
      const checksum = createHash('sha256').update(sql).digest('hex');
      const previous = done.get(file);
      if (previous !== undefined) {
        if (previous !== checksum) {
          throw new Error(`Migration ${file} changed after it was applied`);
        }
        result.skipped.push(file);
        continue;
      }
      await client.query('BEGIN');
      try {
        // drizzle-kit separates statements with `--> statement-breakpoint`
        // comments; a simple query runs them all in one round trip.
        await client.query(sql);
        await client.query('INSERT INTO schema_migrations (name, checksum) VALUES ($1, $2)', [
          file,
          checksum,
        ]);
        await client.query('COMMIT');
      } catch (error) {
        await client.query('ROLLBACK');
        throw new Error(`Migration ${file} failed`, { cause: error });
      }
      result.applied.push(file);
    }
    return result;
  } finally {
    await client.query('SELECT pg_advisory_unlock($1)', [ADVISORY_LOCK_KEY]).catch(() => undefined);
    client.release();
  }
}
