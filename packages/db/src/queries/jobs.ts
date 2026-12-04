import { and, asc, eq, gt, inArray, sql } from 'drizzle-orm';
import { deriveJobStatus, type ResolvedImageOptions } from '@fileflow/contracts';
import type { Db } from '../connection.js';
import { files, jobItems, jobs, type FileRow, type JobItemRow, type JobRow } from '../schema.js';

export interface NewJob {
  id: string;
  ownerId: string;
  idempotencyKey: string;
  operation: 'image.process';
  options: ResolvedImageOptions;
  expiresAt: Date;
  now: Date;
  items: readonly { id: string; inputFileId: string; outputObjectKey: string }[];
}

export interface CreateJobResult {
  job: JobRow;
  items: JobItemRow[];
  /** False when the idempotency key matched an earlier job, which is returned instead. */
  created: boolean;
}

/**
 * Inserts a job and its items atomically. A repeated idempotency key for the
 * same owner returns the original job and creates nothing.
 */
export async function createJob(db: Db, input: NewJob): Promise<CreateJobResult> {
  return db.transaction(async (tx) => {
    const [inserted] = await tx
      .insert(jobs)
      .values({
        id: input.id,
        owner_id: input.ownerId,
        idempotency_key: input.idempotencyKey,
        operation: input.operation,
        options: input.options,
        total_items: input.items.length,
        created_at: input.now,
        started_at: null,
        finished_at: null,
        expires_at: input.expiresAt,
      })
      .onConflictDoNothing({ target: [jobs.owner_id, jobs.idempotency_key] })
      .returning();

    if (!inserted) {
      // A concurrent insert of the same key waits on the unique index until
      // the winner commits, so the winner's row is visible here.
      const [job] = await tx
        .select()
        .from(jobs)
        .where(
          and(eq(jobs.owner_id, input.ownerId), eq(jobs.idempotency_key, input.idempotencyKey)),
        );
      if (!job) throw new Error(`Job for idempotency key ${input.idempotencyKey} vanished`);
      const items = await tx
        .select()
        .from(jobItems)
        .where(eq(jobItems.job_id, job.id))
        .orderBy(asc(jobItems.id));
      return { job, items, created: false };
    }

    const items = await tx
      .insert(jobItems)
      .values(
        input.items.map((item) => ({
          id: item.id,
          job_id: input.id,
          input_file_id: item.inputFileId,
          output_file_id: null,
          output_object_key: item.outputObjectKey,
          created_at: input.now,
          lease_expires_at: null,
          error_code: null,
          error_message: null,
          enqueued_at: null,
          started_at: null,
          finished_at: null,
        })),
      )
      .returning();
    return { job: inserted, items, created: true };
  });
}

export interface JobWithItems {
  job: JobRow;
  items: (JobItemRow & { input: FileRow; output: FileRow | null })[];
}

/** A job the owner can see (theirs, not expired), with its items and files. */
export async function getJobForOwner(
  db: Db,
  jobId: string,
  ownerId: string,
  now: Date,
): Promise<JobWithItems | null> {
  const [job] = await db
    .select()
    .from(jobs)
    .where(and(eq(jobs.id, jobId), eq(jobs.owner_id, ownerId), gt(jobs.expires_at, now)));
  if (!job) return null;

  const items = await db
    .select()
    .from(jobItems)
    .where(eq(jobItems.job_id, jobId))
    .orderBy(asc(jobItems.id));
  const fileIds = items.flatMap((i) => [
    i.input_file_id,
    ...(i.output_file_id ? [i.output_file_id] : []),
  ]);
  const rows = fileIds.length
    ? await db.select().from(files).where(inArray(files.id, fileIds))
    : [];
  const byId = new Map(rows.map((f) => [f.id, f]));

  return {
    job,
    items: items.map((item) => {
      const input = byId.get(item.input_file_id);
      if (!input) throw new Error(`Missing input file ${item.input_file_id}`);
      return {
        ...item,
        input,
        output: item.output_file_id ? (byId.get(item.output_file_id) ?? null) : null,
      };
    }),
  };
}

/**
 * Records one finished item on its job and moves the job to its derived
 * status. Must run inside the transaction that finished the item; the
 * UPDATE takes the job's row lock, so concurrent finishes serialise.
 */
export async function recordItemOutcome(
  tx: Db,
  jobId: string,
  outcome: 'succeeded' | 'failed',
  now: Date,
): Promise<JobRow> {
  const [counted] = await tx
    .update(jobs)
    .set(
      outcome === 'succeeded'
        ? { succeeded_items: sql`${jobs.succeeded_items} + 1` }
        : { failed_items: sql`${jobs.failed_items} + 1` },
    )
    .where(eq(jobs.id, jobId))
    .returning();
  if (!counted) throw new Error(`Job ${jobId} not found`);

  const status = deriveJobStatus({
    total: counted.total_items,
    succeeded: counted.succeeded_items,
    failed: counted.failed_items,
    started: counted.started_at !== null,
  });
  if (status === counted.status) return counted;

  const finished =
    status === 'completed' || status === 'completed_with_errors' || status === 'failed';
  const [updated] = await tx
    .update(jobs)
    .set({ status, ...(finished ? { finished_at: now } : {}) })
    .where(eq(jobs.id, jobId))
    .returning();
  if (!updated) throw new Error(`Job ${jobId} not found`);
  return updated;
}
