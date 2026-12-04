/**
 * Product limits shared by the API (to reject early) and the worker (to
 * enforce on the real bytes). Changing one here changes both.
 */
export const LIMITS = {
  maxUploadBytes: 25 * 1024 * 1024,
  maxFilesPerJob: 20,
  maxFilesPerUploadRequest: 20,
  maxInputPixels: 50_000_000,
  maxOutputDimension: 8000,
  maxFilenameLength: 255,
  /** Files and their outputs are deleted this long after upload. */
  retentionMs: 5 * 60 * 60 * 1000,
  /** How long a worker owns an item before another delivery may take it over. */
  itemLeaseMs: 3 * 60 * 1000,
  /** Cloud Tasks maxAttempts for the image-process queue. */
  maxTaskAttempts: 6,
} as const;
