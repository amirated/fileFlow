import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  bumpEnqueueRound,
  claimItem,
  completeItem,
  failAbandonedItem,
  failItem,
  findOrphanedItems,
  getJobForOwner,
  markItemsEnqueued,
  recordAttempt,
  releaseItem,
} from '../src/index.js';
import { eq } from 'drizzle-orm';
import { files, jobItems, jobs, taskAttempts } from '../src/index.js';
import { createTestDb, type TestDb } from './harness.js';
import { LEASE, T0, at, jobWithItems, outputFor } from './fixtures.js';

let t: TestDb;
beforeAll(async () => {
  t = await createTestDb();
});
afterAll(async () => {
  await t.close();
});

async function itemRow(id: string) {
  const [row] = await t.db.select().from(jobItems).where(eq(jobItems.id, id));
  if (!row) throw new Error(`No item ${id}`);
  return row;
}
async function jobRow(id: string) {
  const [row] = await t.db.select().from(jobs).where(eq(jobs.id, id));
  if (!row) throw new Error(`No job ${id}`);
  return row;
}
async function outputCount(itemId: string) {
  const item = await itemRow(itemId);
  const rows = await t.db
    .select({ id: files.id })
    .from(files)
    .where(eq(files.object_key, item.output_object_key));
  return rows.length;
}

describe('claimItem', () => {
  it('claims a queued item, starts the job and bumps the attempt', async () => {
    const { job, items } = await jobWithItems(t.db, 1);
    const item = items[0]!;

    const result = await claimItem(t.db, { itemId: item.id, now: T0, leaseMs: LEASE });
    expect(result.outcome).toBe('claimed');
    if (result.outcome !== 'claimed') return;
    expect(result.item.attempt).toBe(1);
    expect(result.item.lease_expires_at).toEqual(at(LEASE));
    expect((await jobRow(job.id)).status).toBe('processing');
  });

  it('reports busy while another delivery holds the lease', async () => {
    const { items } = await jobWithItems(t.db, 1);
    await claimItem(t.db, { itemId: items[0]!.id, now: T0, leaseMs: LEASE });
    const second = await claimItem(t.db, { itemId: items[0]!.id, now: at(1000), leaseMs: LEASE });
    expect(second).toEqual({ outcome: 'busy', leaseExpiresAt: at(LEASE) });
  });

  it('reclaims after a crashed worker’s lease expires, with a new fencing token', async () => {
    const { items } = await jobWithItems(t.db, 1);
    await claimItem(t.db, { itemId: items[0]!.id, now: T0, leaseMs: LEASE });
    const reclaimed = await claimItem(t.db, {
      itemId: items[0]!.id,
      now: at(LEASE),
      leaseMs: LEASE,
    });
    expect(reclaimed.outcome).toBe('claimed');
    if (reclaimed.outcome === 'claimed') expect(reclaimed.item.attempt).toBe(2);
  });

  it('lets exactly one of many concurrent deliveries win', async () => {
    const { items } = await jobWithItems(t.db, 1);
    const results = await Promise.all(
      Array.from({ length: 10 }, () =>
        claimItem(t.db, { itemId: items[0]!.id, now: T0, leaseMs: LEASE }),
      ),
    );
    expect(results.filter((r) => r.outcome === 'claimed')).toHaveLength(1);
    expect(results.filter((r) => r.outcome === 'busy')).toHaveLength(9);
    expect((await itemRow(items[0]!.id)).attempt).toBe(1);
  });

  it('returns not_found for unknown items', async () => {
    expect(await claimItem(t.db, { itemId: 'item_nope', now: T0, leaseMs: LEASE })).toEqual({
      outcome: 'not_found',
    });
  });
});

describe('completeItem and duplicate delivery', () => {
  it('finishes the item, stores the output and completes the job', async () => {
    const { job, items, ownerId } = await jobWithItems(t.db, 1);
    const item = items[0]!;
    await claimItem(t.db, { itemId: item.id, now: T0, leaseMs: LEASE });

    const done = await completeItem(t.db, {
      itemId: item.id,
      attempt: 1,
      now: at(2000),
      output: outputFor(item, ownerId),
      inputMeta: { format: 'jpeg', width: 4000, height: 3000 },
    });
    expect(done.outcome).toBe('finished');
    if (done.outcome === 'finished') {
      expect(done.job).toMatchObject({ status: 'completed', succeeded_items: 1, failed_items: 0 });
      expect(done.job.finished_at).toEqual(at(2000));
    }

    const view = await getJobForOwner(t.db, job.id, ownerId, at(3000));
    expect(view?.items[0]?.status).toBe('succeeded');
    expect(view?.items[0]?.input).toMatchObject({ width: 4000, height: 3000 });
    expect(view?.items[0]?.output).toMatchObject({ role: 'output', width: 800, size_bytes: 500 });
  });

  it('acknowledges a duplicate delivery after success without touching anything', async () => {
    const { items, ownerId } = await jobWithItems(t.db, 1);
    const item = items[0]!;
    await claimItem(t.db, { itemId: item.id, now: T0, leaseMs: LEASE });
    await completeItem(t.db, {
      itemId: item.id,
      attempt: 1,
      now: T0,
      output: outputFor(item, ownerId),
    });

    const duplicate = await claimItem(t.db, { itemId: item.id, now: at(5000), leaseMs: LEASE });
    expect(duplicate).toEqual({ outcome: 'already_finished', status: 'succeeded' });
    expect((await itemRow(item.id)).attempt).toBe(1);
    expect(await outputCount(item.id)).toBe(1);
  });

  it('drops a late result from an attempt that lost its lease', async () => {
    const { job, items, ownerId } = await jobWithItems(t.db, 1);
    const item = items[0]!;
    // Attempt 1 stalls past its lease; attempt 2 takes over and succeeds.
    await claimItem(t.db, { itemId: item.id, now: T0, leaseMs: LEASE });
    await claimItem(t.db, { itemId: item.id, now: at(LEASE + 1), leaseMs: LEASE });
    const winner = outputFor(item, ownerId);
    await completeItem(t.db, { itemId: item.id, attempt: 2, now: at(LEASE + 2), output: winner });

    // Attempt 1 finally finishes: it must not overwrite the success.
    const late = await completeItem(t.db, {
      itemId: item.id,
      attempt: 1,
      now: at(LEASE + 3),
      output: outputFor(item, ownerId),
    });
    expect(late).toEqual({ outcome: 'stale' });
    const lateFail = await failItem(t.db, {
      itemId: item.id,
      attempt: 1,
      now: at(LEASE + 4),
      code: 'decode_failed',
      message: 'x',
    });
    expect(lateFail).toEqual({ outcome: 'stale' });

    const row = await itemRow(item.id);
    expect(row).toMatchObject({ status: 'succeeded', output_file_id: winner.fileId });
    expect(await jobRow(job.id)).toMatchObject({ succeeded_items: 1, failed_items: 0 });
  });

  it('drops a result from a stalled attempt even before anyone else finished', async () => {
    const { items, ownerId } = await jobWithItems(t.db, 1);
    const item = items[0]!;
    await claimItem(t.db, { itemId: item.id, now: T0, leaseMs: LEASE });
    await claimItem(t.db, { itemId: item.id, now: at(LEASE + 1), leaseMs: LEASE });

    const stale = await completeItem(t.db, {
      itemId: item.id,
      attempt: 1,
      now: at(LEASE + 2),
      output: outputFor(item, ownerId),
    });
    expect(stale).toEqual({ outcome: 'stale' });
    expect(await outputCount(item.id)).toBe(0);
    expect((await itemRow(item.id)).status).toBe('processing');
  });
});

describe('job aggregation', () => {
  it('counts concurrent finishes correctly and ends completed_with_errors', async () => {
    const { job, items, ownerId } = await jobWithItems(t.db, 6);
    for (const item of items) await claimItem(t.db, { itemId: item.id, now: T0, leaseMs: LEASE });

    await Promise.all(
      items.map((item, i) =>
        i === 0
          ? failItem(t.db, {
              itemId: item.id,
              attempt: 1,
              now: at(10),
              code: 'decode_failed',
              message: 'bad',
            })
          : completeItem(t.db, {
              itemId: item.id,
              attempt: 1,
              now: at(10),
              output: outputFor(item, ownerId),
            }),
      ),
    );
    expect(await jobRow(job.id)).toMatchObject({
      status: 'completed_with_errors',
      succeeded_items: 5,
      failed_items: 1,
      finished_at: at(10),
    });
  });

  it('ends failed when every item fails', async () => {
    const { job, items } = await jobWithItems(t.db, 2);
    for (const item of items) {
      await claimItem(t.db, { itemId: item.id, now: T0, leaseMs: LEASE });
      await failItem(t.db, {
        itemId: item.id,
        attempt: 1,
        now: at(1),
        code: 'pixel_limit_exceeded',
        message: 'too big',
      });
    }
    expect((await jobRow(job.id)).status).toBe('failed');
  });

  it('refuses counter values that exceed the item total', async () => {
    const { job } = await jobWithItems(t.db, 1);
    const error: unknown = await t.db
      .update(jobs)
      .set({ succeeded_items: 2 })
      .where(eq(jobs.id, job.id))
      .then(
        () => null,
        (e: unknown) => e,
      );
    // Drizzle wraps driver errors; the Postgres error is the cause.
    expect(error).toBeInstanceOf(Error);
    expect(String((error as Error).cause)).toMatch(/check constraint/);
  });
});

describe('retry and recovery helpers', () => {
  it('releaseItem lets the next delivery reclaim at once after a retryable error', async () => {
    const { items } = await jobWithItems(t.db, 1);
    const item = items[0]!;
    await claimItem(t.db, { itemId: item.id, now: T0, leaseMs: LEASE });
    expect(
      await releaseItem(t.db, {
        itemId: item.id,
        attempt: 1,
        now: at(100),
        code: 'storage_unavailable',
        message: '503',
      }),
    ).toBe(true);

    const next = await claimItem(t.db, { itemId: item.id, now: at(5100), leaseMs: LEASE });
    expect(next.outcome).toBe('claimed');
    // The old attempt can no longer release or finish.
    expect(
      await releaseItem(t.db, {
        itemId: item.id,
        attempt: 1,
        now: at(5200),
        code: 'storage_unavailable',
        message: '',
      }),
    ).toBe(false);
  });

  it('failAbandonedItem fails only items nobody holds', async () => {
    const { job, items } = await jobWithItems(t.db, 2);
    const [held, abandoned] = [items[0]!, items[1]!];
    await claimItem(t.db, { itemId: held.id, now: T0, leaseMs: LEASE });
    await claimItem(t.db, { itemId: abandoned.id, now: T0, leaseMs: 1000 });

    const now = at(2000);
    const args = { now, code: 'max_attempts_exceeded' as const, message: 'gave up' };
    expect((await failAbandonedItem(t.db, { itemId: held.id, ...args })).outcome).toBe('stale');
    expect((await failAbandonedItem(t.db, { itemId: abandoned.id, ...args })).outcome).toBe(
      'finished',
    );
    expect(await jobRow(job.id)).toMatchObject({ status: 'processing', failed_items: 1 });
  });

  it('finds items whose task was never created, and only one repairer wins a round', async () => {
    const { job, items } = await jobWithItems(t.db, 3);
    await markItemsEnqueued(t.db, [items[0]!.id], T0);
    await claimItem(t.db, { itemId: items[1]!.id, now: T0, leaseMs: LEASE });

    expect(await findOrphanedItems(t.db, { jobId: job.id, olderThan: at(-1), limit: 10 })).toEqual(
      [],
    );
    const orphans = await findOrphanedItems(t.db, {
      jobId: job.id,
      olderThan: at(120_000),
      limit: 10,
    });
    // items[0] was enqueued (and is old enough), items[1] is being processed, items[2] never enqueued.
    expect(orphans.map((o) => o.id).sort()).toEqual([items[0]!.id, items[2]!.id].sort());

    const bumps = await Promise.all([
      bumpEnqueueRound(t.db, { itemId: items[2]!.id, expectedRound: 0, now: at(120_000) }),
      bumpEnqueueRound(t.db, { itemId: items[2]!.id, expectedRound: 0, now: at(120_000) }),
    ]);
    expect(bumps.filter((b) => b === 1)).toHaveLength(1);
    expect(bumps.filter((b) => b === null)).toHaveLength(1);
  });

  it('records task attempts', async () => {
    const { items } = await jobWithItems(t.db, 1);
    await recordAttempt(t.db, {
      itemId: items[0]!.id,
      attempt: 1,
      deliveryCount: 0,
      outcome: 'lease_busy',
      queueWaitMs: 40,
      startedAt: T0,
      finishedAt: at(5),
    });
    const rows = await t.db
      .select()
      .from(taskAttempts)
      .where(eq(taskAttempts.job_item_id, items[0]!.id));
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ outcome: 'lease_busy', queue_wait_ms: 40 });
  });
});
