import { and, asc, eq, inArray, isNull, lte, or, sql, type SQL } from 'drizzle-orm';
import type { ItemErrorCode, ItemStatus } from '@fileflow/contracts';
import type { Db } from '../connection.js';
import {
  files,
  jobItems,
  jobs,
  taskAttempts,
  type AttemptOutcome,
  type JobItemRow,
  type JobRow,
} from '../schema.js';
import { recordItemOutcome } from './jobs.js';

export type ClaimResult =
  | { outcome: 'claimed'; item: JobItemRow }
  /** Already finished: the delivery is a duplicate and should be acknowledged. */
  | { outcome: 'already_finished'; status: Extract<ItemStatus, 'succeeded' | 'failed'> }
  /** Another delivery holds a live lease: try again later. */
  | { outcome: 'busy'; leaseExpiresAt: Date }
  | { outcome: 'not_found' };

/** `and`/`or` are typed as possibly empty; ours never are. */
const never = sql`false`;

/** Nobody is working on the item: queued, or processing with an expired lease. */
function unheldAt(now: Date): SQL {
  return (
    or(
      eq(jobItems.status, 'queued'),
      and(eq(jobItems.status, 'processing'), lte(jobItems.lease_expires_at, now)),
    ) ?? never
  );
}

/** The item is processing and `attempt` still holds it (the fencing check). */
function heldBy(itemId: string, attempt: number): SQL {
  return (
    and(
      eq(jobItems.id, itemId),
      eq(jobItems.status, 'processing'),
      eq(jobItems.attempt, attempt),
    ) ?? never
  );
}

/** `coalesce(column, now)`, cast so Postgres knows the parameter's type. */
function keepFirst(column: typeof jobItems.started_at | typeof jobs.started_at, now: Date): SQL {
  return sql`coalesce(${column}, ${now.toISOString()}::timestamptz)`;
}

/**
 * Takes ownership of an item for `leaseMs`. Succeeds when the item is queued,
 * or when it is processing but the previous owner's lease ran out (it
 * crashed). Each claim increments `attempt`, which is the fencing token the
 * owner must present to finish the item.
 */
export async function claimItem(
  db: Db,
  input: { itemId: string; now: Date; leaseMs: number },
): Promise<ClaimResult> {
  const leaseExpiresAt = new Date(input.now.getTime() + input.leaseMs);
  return db.transaction(async (tx) => {
    const [claimed] = await tx
      .update(jobItems)
      .set({
        status: 'processing',
        attempt: sql`${jobItems.attempt} + 1`,
        lease_expires_at: leaseExpiresAt,
        started_at: keepFirst(jobItems.started_at, input.now),
      })
      .where(and(eq(jobItems.id, input.itemId), unheldAt(input.now)))
      .returning();

    if (claimed) {
      await tx
        .update(jobs)
        .set({ status: 'processing', started_at: keepFirst(jobs.started_at, input.now) })
        .where(and(eq(jobs.id, claimed.job_id), eq(jobs.status, 'queued')));
      return { outcome: 'claimed', item: claimed };
    }

    const [current] = await tx
      .select({ status: jobItems.status, lease_expires_at: jobItems.lease_expires_at })
      .from(jobItems)
      .where(eq(jobItems.id, input.itemId));
    if (!current) return { outcome: 'not_found' };
    if (current.status === 'succeeded' || current.status === 'failed') {
      return { outcome: 'already_finished', status: current.status };
    }
    // Only a processing item with a live lease can get here.
    return { outcome: 'busy', leaseExpiresAt: current.lease_expires_at ?? input.now };
  });
}

class StaleAttempt extends Error {}

export type FinishResult =
  | { outcome: 'finished'; job: JobRow }
  /** The caller's attempt no longer owns the item. Nothing was written. */
  | { outcome: 'stale' };

export interface ItemOutput {
  fileId: string;
  ownerId: string;
  objectKey: string;
  originalName: string;
  format: string;
  sizeBytes: number;
  width: number;
  height: number;
  expiresAt: Date;
}

/**
 * processing -> succeeded, only for the attempt that holds the item.
 * Inserts the output file, records the input's real metadata, and updates
 * the job, all in one transaction. A stale attempt changes nothing.
 */
export async function completeItem(
  db: Db,
  input: {
    itemId: string;
    attempt: number;
    now: Date;
    output: ItemOutput;
    inputMeta?: { format: string; width: number; height: number };
  },
): Promise<FinishResult> {
  try {
    return await db.transaction(async (tx) => {
      const [owned] = await tx
        .select({
          id: jobItems.id,
          job_id: jobItems.job_id,
          input_file_id: jobItems.input_file_id,
        })
        .from(jobItems)
        .where(heldBy(input.itemId, input.attempt))
        .for('update');
      if (!owned) throw new StaleAttempt();

      const o = input.output;
      await tx.insert(files).values({
        id: o.fileId,
        owner_id: o.ownerId,
        role: 'output',
        status: 'uploaded',
        source_file_id: owned.input_file_id,
        object_key: o.objectKey,
        original_name: o.originalName,
        declared_type: null,
        detected_format: o.format,
        size_bytes: o.sizeBytes,
        width: o.width,
        height: o.height,
        uploaded_at: input.now,
        expires_at: o.expiresAt,
      });

      await tx
        .update(jobItems)
        .set({
          status: 'succeeded',
          output_file_id: o.fileId,
          lease_expires_at: null,
          error_code: null,
          error_message: null,
          finished_at: input.now,
        })
        .where(eq(jobItems.id, input.itemId));

      if (input.inputMeta) {
        await tx
          .update(files)
          .set({
            detected_format: input.inputMeta.format,
            width: input.inputMeta.width,
            height: input.inputMeta.height,
          })
          .where(eq(files.id, owned.input_file_id));
      }

      const job = await recordItemOutcome(tx, owned.job_id, 'succeeded', input.now);
      return { outcome: 'finished' as const, job };
    });
  } catch (error) {
    if (error instanceof StaleAttempt) return { outcome: 'stale' };
    throw error;
  }
}

/** processing -> failed, only for the attempt that holds the item. */
export async function failItem(
  db: Db,
  input: { itemId: string; attempt: number; now: Date; code: ItemErrorCode; message: string },
): Promise<FinishResult> {
  return failWhere(db, heldBy(input.itemId, input.attempt), input);
}

/**
 * For the watchdog: fails an item nobody is working on (queued, or
 * processing with an expired lease) once retries are exhausted.
 */
export async function failAbandonedItem(
  db: Db,
  input: { itemId: string; now: Date; code: ItemErrorCode; message: string },
): Promise<FinishResult> {
  return failWhere(db, and(eq(jobItems.id, input.itemId), unheldAt(input.now)) ?? never, input);
}

async function failWhere(
  db: Db,
  guard: SQL,
  input: { now: Date; code: ItemErrorCode; message: string },
): Promise<FinishResult> {
  return db.transaction(async (tx) => {
    const [failed] = await tx
      .update(jobItems)
      .set({
        status: 'failed',
        lease_expires_at: null,
        error_code: input.code,
        error_message: input.message.slice(0, 500),
        finished_at: input.now,
      })
      .where(guard)
      .returning({ job_id: jobItems.job_id });
    if (!failed) return { outcome: 'stale' as const };
    const job = await recordItemOutcome(tx, failed.job_id, 'failed', input.now);
    return { outcome: 'finished' as const, job };
  });
}

/**
 * Gives up the lease after a retryable error so the next delivery can claim
 * the item immediately instead of waiting for the lease to run out.
 */
export async function releaseItem(
  db: Db,
  input: { itemId: string; attempt: number; now: Date; code: ItemErrorCode; message: string },
): Promise<boolean> {
  const rows = await db
    .update(jobItems)
    .set({
      lease_expires_at: input.now,
      error_code: input.code,
      error_message: input.message.slice(0, 500),
    })
    .where(heldBy(input.itemId, input.attempt))
    .returning({ id: jobItems.id });
  return rows.length > 0;
}

export async function markItemsEnqueued(db: Db, itemIds: readonly string[], now: Date) {
  if (itemIds.length === 0) return;
  await db
    .update(jobItems)
    .set({ enqueued_at: now })
    .where(and(inArray(jobItems.id, [...itemIds]), isNull(jobItems.enqueued_at)));
}

/**
 * Queued items with no claim since `olderThan`: their task was probably
 * never created (the API died between commit and enqueue).
 */
export async function findOrphanedItems(
  db: Db,
  input: { jobId?: string; olderThan: Date; limit: number },
): Promise<JobItemRow[]> {
  return db
    .select()
    .from(jobItems)
    .where(
      and(
        eq(jobItems.status, 'queued'),
        eq(jobItems.attempt, 0),
        lte(sql`coalesce(${jobItems.enqueued_at}, ${jobItems.created_at})`, input.olderThan),
        input.jobId ? eq(jobItems.job_id, input.jobId) : undefined,
      ),
    )
    .orderBy(asc(jobItems.id))
    .limit(input.limit);
}

/**
 * Reserves the next enqueue round for an orphaned item, so concurrent
 * repairers pick distinct Cloud Tasks names and only one wins.
 */
export async function bumpEnqueueRound(
  db: Db,
  input: { itemId: string; expectedRound: number; now: Date },
): Promise<number | null> {
  const [row] = await db
    .update(jobItems)
    .set({ enqueue_round: sql`${jobItems.enqueue_round} + 1`, enqueued_at: input.now })
    .where(
      and(
        eq(jobItems.id, input.itemId),
        eq(jobItems.status, 'queued'),
        eq(jobItems.enqueue_round, input.expectedRound),
      ),
    )
    .returning({ enqueue_round: jobItems.enqueue_round });
  return row ? row.enqueue_round : null;
}

export async function recordAttempt(
  db: Db,
  input: {
    itemId: string;
    attempt: number;
    deliveryCount: number;
    outcome: AttemptOutcome;
    errorCode?: string;
    queueWaitMs?: number;
    durationMs?: number;
    startedAt: Date;
    finishedAt: Date;
  },
): Promise<void> {
  await db.insert(taskAttempts).values({
    job_item_id: input.itemId,
    attempt: input.attempt,
    delivery_count: input.deliveryCount,
    outcome: input.outcome,
    error_code: input.errorCode ?? null,
    queue_wait_ms: input.queueWaitMs ?? null,
    duration_ms: input.durationMs ?? null,
    started_at: input.startedAt,
    finished_at: input.finishedAt,
  });
}
