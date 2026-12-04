import Type, { type Static } from 'typebox';
import {
  literalUnion as lit,
  ACCEPTED_UPLOAD_CONTENT_TYPES,
  OUTPUT_FORMATS,
  JOB_STATUSES,
  ITEM_STATUSES,
} from './enums.js';
import { FileId, ItemId, JobId } from './ids.js';
import { LIMITS } from './limits.js';
import { ImageProcessOptions } from './options.js';

const IsoDateTime = Type.String({ format: 'date-time' });

// POST /v1/uploads ---------------------------------------------------------

export const CreateUploadsRequest = Type.Object(
  {
    files: Type.Array(
      Type.Object(
        {
          clientRef: Type.String({ minLength: 1, maxLength: 64 }),
          filename: Type.String({ minLength: 1, maxLength: LIMITS.maxFilenameLength }),
          contentType: lit(ACCEPTED_UPLOAD_CONTENT_TYPES),
          sizeBytes: Type.Integer({ minimum: 1, maximum: LIMITS.maxUploadBytes }),
        },
        { additionalProperties: false },
      ),
      { minItems: 1, maxItems: LIMITS.maxFilesPerUploadRequest },
    ),
  },
  { additionalProperties: false },
);
export type CreateUploadsRequest = Static<typeof CreateUploadsRequest>;

export const CreateUploadsResponse = Type.Object({
  uploads: Type.Array(
    Type.Object({
      clientRef: Type.String(),
      fileId: FileId,
      method: Type.Literal('PUT'),
      uploadUrl: Type.String(),
      requiredHeaders: Type.Record(Type.String(), Type.String()),
      expiresAt: IsoDateTime,
    }),
  ),
  /** When these files (and anything made from them) are deleted. */
  filesExpireAt: IsoDateTime,
});
export type CreateUploadsResponse = Static<typeof CreateUploadsResponse>;

// POST /v1/uploads/{fileId}/complete ----------------------------------------

export const FileView = Type.Object({
  id: FileId,
  name: Type.String(),
  status: lit(['pending_upload', 'uploaded', 'rejected', 'expired'] as const),
  format: Type.Union([Type.String(), Type.Null()]),
  sizeBytes: Type.Union([Type.Integer(), Type.Null()]),
  width: Type.Union([Type.Integer(), Type.Null()]),
  height: Type.Union([Type.Integer(), Type.Null()]),
  expiresAt: IsoDateTime,
});
export type FileView = Static<typeof FileView>;

export const CompleteUploadResponse = Type.Object({ file: FileView });
export type CompleteUploadResponse = Static<typeof CompleteUploadResponse>;

// POST /v1/jobs --------------------------------------------------------------

export const CreateJobRequest = Type.Object(
  {
    operation: Type.Literal('image.process'),
    fileIds: Type.Array(FileId, {
      minItems: 1,
      maxItems: LIMITS.maxFilesPerJob,
      uniqueItems: true,
    }),
    options: ImageProcessOptions,
  },
  { additionalProperties: false },
);
export type CreateJobRequest = Static<typeof CreateJobRequest>;

export const IDEMPOTENCY_KEY_HEADER = 'idempotency-key';
export const IdempotencyKey = Type.String({ pattern: '^[A-Za-z0-9_-]{8,128}$' });

// GET /v1/jobs/{jobId} -------------------------------------------------------

const ItemFile = Type.Object({
  fileId: FileId,
  name: Type.String(),
  format: Type.Union([Type.String(), Type.Null()]),
  sizeBytes: Type.Union([Type.Integer(), Type.Null()]),
  width: Type.Union([Type.Integer(), Type.Null()]),
  height: Type.Union([Type.Integer(), Type.Null()]),
});

export const JobItemView = Type.Object({
  id: ItemId,
  status: lit(ITEM_STATUSES),
  input: ItemFile,
  output: Type.Union([ItemFile, Type.Null()]),
  error: Type.Union([Type.Object({ code: Type.String(), message: Type.String() }), Type.Null()]),
});
export type JobItemView = Static<typeof JobItemView>;

export const JobView = Type.Object({
  id: JobId,
  status: lit(JOB_STATUSES),
  operation: Type.Literal('image.process'),
  options: ImageProcessOptions,
  progress: Type.Object({
    total: Type.Integer(),
    queued: Type.Integer(),
    processing: Type.Integer(),
    succeeded: Type.Integer(),
    failed: Type.Integer(),
  }),
  createdAt: IsoDateTime,
  expiresAt: IsoDateTime,
  items: Type.Array(JobItemView),
});
export type JobView = Static<typeof JobView>;

// GET /v1/jobs/{jobId}/outputs and download URLs -----------------------------

export const OutputView = Type.Object({
  itemId: ItemId,
  fileId: FileId,
  name: Type.String(),
  format: lit(OUTPUT_FORMATS),
  sizeBytes: Type.Integer(),
  width: Type.Integer(),
  height: Type.Integer(),
});
export const OutputsResponse = Type.Object({ jobId: JobId, outputs: Type.Array(OutputView) });
export type OutputsResponse = Static<typeof OutputsResponse>;

export const DownloadUrlQuery = Type.Object({
  disposition: Type.Union([Type.Literal('inline'), Type.Literal('attachment')], {
    default: 'attachment',
  }),
});
export const DownloadUrlResponse = Type.Object({
  fileId: FileId,
  url: Type.String(),
  filename: Type.String(),
  expiresAt: IsoDateTime,
});
export type DownloadUrlResponse = Static<typeof DownloadUrlResponse>;

export const JobDownloadUrlsResponse = Type.Object({
  jobId: JobId,
  files: Type.Array(DownloadUrlResponse),
});
export type JobDownloadUrlsResponse = Static<typeof JobDownloadUrlsResponse>;
