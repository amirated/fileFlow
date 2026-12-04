import { newId, objectKeys, type ResolvedImageOptions } from '@fileflow/contracts';
import { createJob, insertOriginalFiles, markFileUploaded, type Db } from '../src/index.js';

export const T0 = new Date('2026-12-04T10:00:00.000Z');
export const at = (ms: number) => new Date(T0.getTime() + ms);
export const HOUR = 60 * 60 * 1000;
export const LEASE = 3 * 60 * 1000;

export const OPTIONS: ResolvedImageOptions = {
  format: 'webp',
  width: 800,
  fit: 'inside',
  withoutEnlargement: true,
};

export async function uploadedFiles(db: Db, ownerId: string, count: number): Promise<string[]> {
  const ids = Array.from({ length: count }, () => newId('file'));
  await insertOriginalFiles(
    db,
    ids.map((id) => ({
      id,
      ownerId,
      objectKey: objectKeys.upload(id),
      originalName: `${id}.jpg`,
      declaredType: 'image/jpeg',
      expiresAt: at(5 * HOUR),
    })),
  );
  for (const id of ids) {
    await markFileUploaded(db, {
      fileId: id,
      ownerId,
      sizeBytes: 1000,
      detectedFormat: 'jpeg',
      now: T0,
    });
  }
  return ids;
}

export async function jobWithItems(db: Db, count: number, ownerId = 'owner_a') {
  const fileIds = await uploadedFiles(db, ownerId, count);
  const jobId = newId('job');
  const result = await createJob(db, {
    id: jobId,
    ownerId,
    idempotencyKey: newId('job'),
    operation: 'image.process',
    options: OPTIONS,
    expiresAt: at(5 * HOUR),
    now: T0,
    items: fileIds.map((inputFileId) => {
      const id = newId('item');
      return { id, inputFileId, outputObjectKey: objectKeys.output(jobId, id, 'webp') };
    }),
  });
  return { ...result, ownerId, fileIds };
}

export function outputFor(item: { id: string; job_id: string }, ownerId = 'owner_a') {
  return {
    fileId: newId('file'),
    ownerId,
    objectKey: objectKeys.output(item.job_id, item.id, 'webp'),
    originalName: 'out.webp',
    format: 'webp',
    sizeBytes: 500,
    width: 800,
    height: 600,
    expiresAt: at(5 * HOUR),
  };
}
