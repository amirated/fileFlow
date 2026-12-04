import Type, { type Static } from 'typebox';
import { FileId, ItemId, JobId } from './ids.js';
import { ImageProcessOptions } from './options.js';

/**
 * Bodies Cloud Tasks delivers to the worker. They carry references only,
 * never file contents. The worker re-reads keys and options from Postgres
 * and treats everything here except the IDs as hints.
 */

export const ImageProcessTask = Type.Object(
  {
    v: Type.Literal(1),
    operation: Type.Literal('image.process'),
    jobId: JobId,
    jobItemId: ItemId,
    fileId: FileId,
    inputObject: Type.String({ minLength: 1, maxLength: 1024 }),
    outputObject: Type.String({ minLength: 1, maxLength: 1024 }),
    options: ImageProcessOptions,
    correlationId: Type.String({ maxLength: 128 }),
  },
  { additionalProperties: false },
);
export type ImageProcessTask = Static<typeof ImageProcessTask>;

export const JobWatchdogTask = Type.Object(
  { v: Type.Literal(1), jobId: JobId, correlationId: Type.String({ maxLength: 128 }) },
  { additionalProperties: false },
);
export type JobWatchdogTask = Static<typeof JobWatchdogTask>;

const ULID = '[0-9A-HJKMNP-TV-Z]{26}';
/** Only keys FileFlow itself generates: no traversal, no other prefixes. */
export const OBJECT_KEY_PATTERN = `^(uploads/file_${ULID}|processed/job_${ULID}/item_${ULID}\\.(jpg|png|webp|avif))$`;

/** Deletes one Cloud Storage object. Never touches the database. */
export const ExpireObjectTask = Type.Object(
  {
    v: Type.Literal(1),
    objectKey: Type.String({ pattern: OBJECT_KEY_PATTERN }),
  },
  { additionalProperties: false },
);
export type ExpireObjectTask = Static<typeof ExpireObjectTask>;

/** Deterministic Cloud Tasks names, so a repeated enqueue is deduplicated. */
export const taskNames = {
  imageProcess: (itemId: string, round = 0) => (round === 0 ? itemId : `${itemId}-r${round}`),
  watchdog: (jobId: string, round = 0) => `watchdog-${jobId}-${round}`,
  expireObject: (fileId: string) => `expire-${fileId}`,
};

/** Deterministic object keys: a retry always writes the same key. */
export const objectKeys = {
  upload: (fileId: string) => `uploads/${fileId}`,
  output: (jobId: string, itemId: string, extension: string) =>
    `processed/${jobId}/${itemId}.${extension}`,
};
