import { sql } from 'drizzle-orm';
import {
  bigint,
  bigserial,
  check,
  index,
  integer,
  jsonb,
  pgEnum,
  pgTable,
  text,
  timestamp,
  unique,
  type AnyPgColumn,
} from 'drizzle-orm/pg-core';
import {
  FILE_ROLES,
  FILE_STATUSES,
  ITEM_STATUSES,
  JOB_STATUSES,
  type ResolvedImageOptions,
} from '@fileflow/contracts';

// Column keys stay snake_case so rows read the same in TypeScript as in SQL.
// After editing this file run `npm run db:generate` to add a migration.

const tstz = (name: string) => timestamp(name, { withTimezone: true, mode: 'date' });

export const fileRole = pgEnum('file_role', FILE_ROLES);
export const fileStatus = pgEnum('file_status', FILE_STATUSES);
export const jobStatus = pgEnum('job_status', JOB_STATUSES);
export const itemStatus = pgEnum('item_status', ITEM_STATUSES);

/** Every stored object: uploaded originals and processed outputs. */
export const files = pgTable(
  'files',
  {
    id: text('id').primaryKey(),
    owner_id: text('owner_id').notNull(),
    role: fileRole('role').notNull(),
    status: fileStatus('status').notNull(),
    source_file_id: text('source_file_id').references((): AnyPgColumn => files.id, {
      onDelete: 'cascade',
    }),
    object_key: text('object_key').notNull().unique('files_object_key_key'),
    original_name: text('original_name').notNull(),
    declared_type: text('declared_type'),
    detected_format: text('detected_format'),
    size_bytes: bigint('size_bytes', { mode: 'number' }),
    width: integer('width'),
    height: integer('height'),
    created_at: tstz('created_at').notNull().defaultNow(),
    uploaded_at: tstz('uploaded_at'),
    expires_at: tstz('expires_at').notNull(),
  },
  (t) => [
    index('files_owner_created_idx').on(t.owner_id, t.created_at.desc()),
    index('files_expires_idx')
      .on(t.expires_at)
      .where(sql`${t.status} <> 'expired'`),
    check('files_size_bytes_check', sql`${t.size_bytes} >= 0`),
    check('files_width_check', sql`${t.width} > 0`),
    check('files_height_check', sql`${t.height} > 0`),
    check(
      'files_role_source_check',
      sql`(${t.role} = 'output') = (${t.source_file_id} IS NOT NULL)`,
    ),
  ],
);

/** One user submission: an operation and its options over a set of files. */
export const jobs = pgTable(
  'jobs',
  {
    id: text('id').primaryKey(),
    owner_id: text('owner_id').notNull(),
    idempotency_key: text('idempotency_key').notNull(),
    operation: text('operation').notNull(),
    options: jsonb('options').$type<ResolvedImageOptions>().notNull(),
    status: jobStatus('status').notNull().default('queued'),
    total_items: integer('total_items').notNull(),
    succeeded_items: integer('succeeded_items').notNull().default(0),
    failed_items: integer('failed_items').notNull().default(0),
    created_at: tstz('created_at').notNull().defaultNow(),
    started_at: tstz('started_at'),
    finished_at: tstz('finished_at'),
    expires_at: tstz('expires_at').notNull(),
  },
  (t) => [
    unique('jobs_owner_idempotency_key').on(t.owner_id, t.idempotency_key),
    index('jobs_expires_idx').on(t.expires_at),
    check('jobs_total_items_check', sql`${t.total_items} > 0`),
    check('jobs_succeeded_items_check', sql`${t.succeeded_items} >= 0`),
    check('jobs_failed_items_check', sql`${t.failed_items} >= 0`),
    check('jobs_counts_check', sql`${t.succeeded_items} + ${t.failed_items} <= ${t.total_items}`),
  ],
);

/** One input file through one operation: the unit Cloud Tasks delivers. */
export const jobItems = pgTable(
  'job_items',
  {
    id: text('id').primaryKey(),
    job_id: text('job_id')
      .notNull()
      .references(() => jobs.id, { onDelete: 'cascade' }),
    input_file_id: text('input_file_id')
      .notNull()
      .references(() => files.id, { onDelete: 'cascade' }),
    output_file_id: text('output_file_id')
      .unique('job_items_output_file_id_key')
      .references(() => files.id, { onDelete: 'set null' }),
    output_object_key: text('output_object_key')
      .notNull()
      .unique('job_items_output_object_key_key'),
    status: itemStatus('status').notNull().default('queued'),
    attempt: integer('attempt').notNull().default(0),
    enqueue_round: integer('enqueue_round').notNull().default(0),
    lease_expires_at: tstz('lease_expires_at'),
    error_code: text('error_code'),
    error_message: text('error_message'),
    created_at: tstz('created_at').notNull().defaultNow(),
    enqueued_at: tstz('enqueued_at'),
    started_at: tstz('started_at'),
    finished_at: tstz('finished_at'),
  },
  (t) => [
    unique('job_items_job_input_key').on(t.job_id, t.input_file_id),
    index('job_items_job_idx').on(t.job_id),
    index('job_items_open_idx')
      .on(t.status, t.lease_expires_at)
      .where(sql`${t.status} IN ('queued', 'processing')`),
    check('job_items_attempt_check', sql`${t.attempt} >= 0`),
    check('job_items_enqueue_round_check', sql`${t.enqueue_round} >= 0`),
    check(
      'job_items_lease_check',
      sql`${t.status} <> 'processing' OR ${t.lease_expires_at} IS NOT NULL`,
    ),
    check('job_items_error_check', sql`${t.status} <> 'failed' OR ${t.error_code} IS NOT NULL`),
  ],
);

export const ATTEMPT_OUTCOMES = [
  'succeeded',
  'retryable_error',
  'permanent_error',
  'duplicate_ignored',
  'lease_busy',
  'stale_result',
] as const;
export type AttemptOutcome = (typeof ATTEMPT_OUTCOMES)[number];

/** Append-only record of each task delivery, for debugging and retry metrics. */
export const taskAttempts = pgTable(
  'task_attempts',
  {
    id: bigserial('id', { mode: 'number' }).primaryKey(),
    job_item_id: text('job_item_id')
      .notNull()
      .references(() => jobItems.id, { onDelete: 'cascade' }),
    attempt: integer('attempt').notNull(),
    delivery_count: integer('delivery_count').notNull(),
    outcome: text('outcome', { enum: ATTEMPT_OUTCOMES }).notNull(),
    error_code: text('error_code'),
    queue_wait_ms: integer('queue_wait_ms'),
    duration_ms: integer('duration_ms'),
    started_at: tstz('started_at').notNull(),
    finished_at: tstz('finished_at'),
  },
  (t) => [
    index('task_attempts_item_idx').on(t.job_item_id),
    check(
      'task_attempts_outcome_check',
      sql.raw(`outcome IN (${ATTEMPT_OUTCOMES.map((o) => `'${o}'`).join(', ')})`),
    ),
  ],
);

export type FileRow = typeof files.$inferSelect;
export type NewFile = typeof files.$inferInsert;
export type JobRow = typeof jobs.$inferSelect;
export type JobItemRow = typeof jobItems.$inferSelect;
export type TaskAttemptRow = typeof taskAttempts.$inferSelect;
