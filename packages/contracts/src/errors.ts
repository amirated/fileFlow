import Type, { type Static } from 'typebox';

/** Machine-readable error codes returned by the public API. */
export const API_ERROR_CODES = [
  'invalid_request',
  'not_found',
  'unsupported_format',
  'too_large',
  'upload_missing',
  'file_not_ready',
  'too_many_files',
  'rate_limited',
  'idempotency_conflict',
  'internal_error',
] as const;
export type ApiErrorCode = (typeof API_ERROR_CODES)[number];

/**
 * Why an item failed. `retryable` errors are retried by Cloud Tasks;
 * the rest fail the item at once.
 */
export const ITEM_ERROR_CODES = {
  decode_failed: { retryable: false },
  unsupported_format: { retryable: false },
  pixel_limit_exceeded: { retryable: false },
  invalid_options: { retryable: false },
  input_missing: { retryable: false },
  max_attempts_exceeded: { retryable: false },
  storage_unavailable: { retryable: true },
  database_unavailable: { retryable: true },
  out_of_memory: { retryable: true },
  internal_error: { retryable: true },
} as const satisfies Record<string, { retryable: boolean }>;
export type ItemErrorCode = keyof typeof ITEM_ERROR_CODES;

export const ErrorBody = Type.Object({
  error: Type.Object({
    code: Type.String(),
    message: Type.String(),
    details: Type.Optional(Type.Unknown()),
  }),
  requestId: Type.String(),
});
export type ErrorBody = Static<typeof ErrorBody>;
