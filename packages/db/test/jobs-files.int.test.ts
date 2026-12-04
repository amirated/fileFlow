import { cp, mkdtemp, readFile, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { newId, objectKeys } from '@fileflow/contracts';
import { count, eq } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  MIGRATIONS_DIR,
  createJob,
  getJobForOwner,
  getOwnedFiles,
  insertOriginalFiles,
  jobs,
  markFileRejected,
  markFileUploaded,
  migrate,
} from '../src/index.js';
import { createTestDb, type TestDb } from './harness.js';
import { HOUR, OPTIONS, T0, at, uploadedFiles } from './fixtures.js';

let t: TestDb;
beforeAll(async () => {
  t = await createTestDb();
});
afterAll(async () => {
  await t.close();
});

describe('migrations', () => {
  it('are idempotent', async () => {
    const again = await migrate(t.pool);
    expect(again.applied).toEqual([]);
    expect(again.skipped).toContain('0000_initial.sql');
  });

  it('refuse to run when an applied migration was edited', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'ff-mig-'));
    await cp(MIGRATIONS_DIR, dir, { recursive: true });
    const file = join(dir, '0000_initial.sql');
    await writeFile(file, `${await readFile(file, 'utf8')}\n-- edited\n`);
    await expect(migrate(t.pool, dir)).rejects.toThrow(/changed after it was applied/);
  });
});

describe('files', () => {
  async function pendingFile(ownerId: string, expiresAt = at(5 * HOUR)) {
    const id = newId('file');
    await insertOriginalFiles(t.db, [
      {
        id,
        ownerId,
        objectKey: objectKeys.upload(id),
        originalName: 'a.png',
        declaredType: 'image/png',
        expiresAt,
      },
    ]);
    return id;
  }

  it('marks an upload complete once, and repeats are harmless', async () => {
    const id = await pendingFile('owner_f');
    const args = {
      fileId: id,
      ownerId: 'owner_f',
      sizeBytes: 1234,
      detectedFormat: 'png',
      now: T0,
    };
    const first = await markFileUploaded(t.db, args);
    const second = await markFileUploaded(t.db, { ...args, now: at(1000) });
    expect(first).toMatchObject({ status: 'uploaded', size_bytes: 1234, uploaded_at: T0 });
    expect(second).toEqual(first);
  });

  it('hides other owners’ and expired files', async () => {
    const mine = await pendingFile('owner_g');
    const expired = await pendingFile('owner_g', at(-1));
    expect(
      await markFileUploaded(t.db, {
        fileId: mine,
        ownerId: 'someone_else',
        sizeBytes: 1,
        detectedFormat: 'png',
        now: T0,
      }),
    ).toBeNull();
    expect(
      await markFileUploaded(t.db, {
        fileId: expired,
        ownerId: 'owner_g',
        sizeBytes: 1,
        detectedFormat: 'png',
        now: T0,
      }),
    ).toBeNull();
    expect((await getOwnedFiles(t.db, 'owner_g', [mine, expired], T0)).map((f) => f.id)).toEqual([
      mine,
    ]);
  });

  it('a rejected file can never become uploaded', async () => {
    const id = await pendingFile('owner_h');
    expect(
      await markFileRejected(t.db, { fileId: id, ownerId: 'owner_h', sizeBytes: 10, now: T0 }),
    ).toBe(true);
    expect(
      await markFileUploaded(t.db, {
        fileId: id,
        ownerId: 'owner_h',
        sizeBytes: 10,
        detectedFormat: 'png',
        now: T0,
      }),
    ).toBeNull();
  });
});

describe('createJob', () => {
  async function submit(ownerId: string, key: string, fileIds: string[]) {
    const jobId = newId('job');
    return createJob(t.db, {
      id: jobId,
      ownerId,
      idempotencyKey: key,
      operation: 'image.process',
      options: OPTIONS,
      expiresAt: at(5 * HOUR),
      now: T0,
      items: fileIds.map((inputFileId) => {
        const id = newId('item');
        return { id, inputFileId, outputObjectKey: objectKeys.output(jobId, id, 'webp') };
      }),
    });
  }

  it('returns the original job when the idempotency key repeats', async () => {
    const files = await uploadedFiles(t.db, 'owner_j', 2);
    const first = await submit('owner_j', 'key-0000001', files);
    const replay = await submit('owner_j', 'key-0000001', files);

    expect(first.created).toBe(true);
    expect(replay.created).toBe(false);
    expect(replay.job.id).toBe(first.job.id);
    expect(replay.items.map((i) => i.id).sort()).toEqual(first.items.map((i) => i.id).sort());
    const [row] = await t.db.select({ n: count() }).from(jobs).where(eq(jobs.owner_id, 'owner_j'));
    expect(row?.n).toBe(1);
  });

  it('creates exactly one job when the same key is submitted concurrently', async () => {
    const files = await uploadedFiles(t.db, 'owner_k', 1);
    const results = await Promise.all(
      Array.from({ length: 5 }, () => submit('owner_k', 'key-race-01', files)),
    );
    expect(results.filter((r) => r.created)).toHaveLength(1);
    expect(new Set(results.map((r) => r.job.id)).size).toBe(1);
  });

  it('scopes idempotency keys per owner', async () => {
    const a = await submit('owner_l1', 'shared-key-1', await uploadedFiles(t.db, 'owner_l1', 1));
    const b = await submit('owner_l2', 'shared-key-1', await uploadedFiles(t.db, 'owner_l2', 1));
    expect(a.job.id).not.toBe(b.job.id);
    expect(b.created).toBe(true);
  });

  it('stores resolved options and hides the job from other owners and after expiry', async () => {
    const { job } = await submit(
      'owner_m',
      'key-view-001',
      await uploadedFiles(t.db, 'owner_m', 1),
    );
    expect(job.options).toEqual(OPTIONS);
    expect(await getJobForOwner(t.db, job.id, 'owner_m', T0)).not.toBeNull();
    expect(await getJobForOwner(t.db, job.id, 'intruder', T0)).toBeNull();
    expect(await getJobForOwner(t.db, job.id, 'owner_m', at(5 * HOUR))).toBeNull();
  });
});
