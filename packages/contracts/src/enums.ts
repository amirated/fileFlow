import Type, { type Static, type TLiteral, type TUnion } from 'typebox';

type LiteralUnion<T extends readonly string[]> = TUnion<{
  -readonly [K in keyof T]: TLiteral<T[K]>;
}>;

/** A schema accepting exactly one of `values`, typed as that union. */
export function literalUnion<const T extends readonly string[]>(values: T): LiteralUnion<T> {
  return Type.Union(values.map((v) => Type.Literal(v))) as unknown as LiteralUnion<T>;
}

export const FILE_ROLES = ['original', 'output'] as const;
export type FileRole = (typeof FILE_ROLES)[number];

export const FILE_STATUSES = ['pending_upload', 'uploaded', 'rejected', 'expired'] as const;
export type FileStatus = (typeof FILE_STATUSES)[number];

export const JOB_STATUSES = [
  'queued',
  'processing',
  'completed',
  'completed_with_errors',
  'failed',
] as const;
export type JobStatus = (typeof JOB_STATUSES)[number];

export const ITEM_STATUSES = ['queued', 'processing', 'succeeded', 'failed'] as const;
export type ItemStatus = (typeof ITEM_STATUSES)[number];

/** Image formats Sharp can decode that V1 accepts as input. */
export const INPUT_FORMATS = ['jpeg', 'png', 'webp', 'avif', 'gif', 'tiff'] as const;
export type InputFormat = (typeof INPUT_FORMATS)[number];

/** Formats V1 can produce. */
export const OUTPUT_FORMATS = ['jpeg', 'png', 'webp', 'avif'] as const;
export type OutputFormat = (typeof OUTPUT_FORMATS)[number];

export const OUTPUT_EXTENSIONS: Record<OutputFormat, string> = {
  jpeg: 'jpg',
  png: 'png',
  webp: 'webp',
  avif: 'avif',
};

export const OUTPUT_CONTENT_TYPES: Record<OutputFormat, string> = {
  jpeg: 'image/jpeg',
  png: 'image/png',
  webp: 'image/webp',
  avif: 'image/avif',
};

/** Content types a browser may declare when starting an upload. */
export const ACCEPTED_UPLOAD_CONTENT_TYPES = [
  'image/jpeg',
  'image/png',
  'image/webp',
  'image/avif',
  'image/gif',
  'image/tiff',
] as const;

/** Operations a job can run. PDF operations will be added here later. */
export const OPERATIONS = ['image.process'] as const;
export type Operation = (typeof OPERATIONS)[number];

export const JobStatusSchema = literalUnion(JOB_STATUSES);
export const ItemStatusSchema = literalUnion(ITEM_STATUSES);
export const OutputFormatSchema = literalUnion(OUTPUT_FORMATS);
export const InputFormatSchema = literalUnion(INPUT_FORMATS);
export type JobStatusValue = Static<typeof JobStatusSchema>;
