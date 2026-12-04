#!/usr/bin/env node
import { createPool } from '../connection.js';
import { migrate } from '../migrate.js';

const connectionString = process.env['DATABASE_URL'];
if (!connectionString) {
  process.stderr.write('DATABASE_URL is not set\n');
  process.exit(1);
}

const pool = createPool({
  connectionString,
  maxConnections: 1,
  applicationName: 'fileflow-migrate',
});
try {
  const { applied, skipped } = await migrate(pool);
  process.stdout.write(
    `${JSON.stringify({ severity: 'INFO', message: 'migrations finished', applied, skipped })}\n`,
  );
} finally {
  await pool.end();
}
