import { describe, expect, it } from 'vitest';
import Value from 'typebox/value';
import {
  CreateJobRequest,
  CreateUploadsRequest,
  ExpireObjectTask,
  ImageProcessOptions,
  ImageProcessTask,
  LIMITS,
  isId,
  newId,
  objectKeys,
  resolveImageOptions,
  taskNames,
} from '../src/index.js';

describe('ids', () => {
  it('generates prefixed, time-sortable ULIDs', () => {
    const a = newId('job', 1_000);
    const b = newId('job', 2_000);
    expect(isId('job', a)).toBe(true);
    expect(isId('file', a)).toBe(false);
    expect(a < b).toBe(true);
  });
});

describe('ImageProcessOptions', () => {
  it('fills defaults for fit and withoutEnlargement', () => {
    const input = { format: 'webp' as const, width: 800 };
    expect(Value.Check(ImageProcessOptions, input)).toBe(true);
    expect(resolveImageOptions(input)).toEqual({
      format: 'webp',
      width: 800,
      fit: 'inside',
      withoutEnlargement: true,
    });
    expect(Value.Default(ImageProcessOptions, { ...input })).toMatchObject({ fit: 'inside' });
  });

  it.each([
    [{ format: 'bmp' }],
    [{ format: 'png', width: 0 }],
    [{ format: 'png', width: LIMITS.maxOutputDimension + 1 }],
    [{ format: 'png', quality: 101 }],
    [{ format: 'png', fit: 'stretch' }],
    [{ format: 'png', url: 'http://evil.example' }],
  ])('rejects %o', (options) => {
    expect(Value.Check(ImageProcessOptions, Value.Default(ImageProcessOptions, options))).toBe(
      false,
    );
  });
});

describe('CreateUploadsRequest', () => {
  const file = { clientRef: 'a', filename: 'a.jpg', contentType: 'image/jpeg', sizeBytes: 10 };

  it('accepts a valid request', () => {
    expect(Value.Check(CreateUploadsRequest, { files: [file] })).toBe(true);
  });

  it('rejects oversized files, SVG and too many files', () => {
    expect(
      Value.Check(CreateUploadsRequest, {
        files: [{ ...file, sizeBytes: LIMITS.maxUploadBytes + 1 }],
      }),
    ).toBe(false);
    expect(
      Value.Check(CreateUploadsRequest, { files: [{ ...file, contentType: 'image/svg+xml' }] }),
    ).toBe(false);
    expect(
      Value.Check(CreateUploadsRequest, {
        files: Array.from({ length: LIMITS.maxFilesPerUploadRequest + 1 }, () => file),
      }),
    ).toBe(false);
  });
});

describe('CreateJobRequest', () => {
  it('rejects duplicate file IDs', () => {
    const id = newId('file');
    expect(
      Value.Check(CreateJobRequest, {
        operation: 'image.process',
        fileIds: [id, id],
        options: { format: 'png', fit: 'inside', withoutEnlargement: true },
      }),
    ).toBe(false);
  });
});

describe('task contracts', () => {
  const jobId = newId('job');
  const itemId = newId('item');
  const fileId = newId('file');

  it('accepts a well-formed image task', () => {
    const task = {
      v: 1,
      operation: 'image.process',
      jobId,
      jobItemId: itemId,
      fileId,
      inputObject: objectKeys.upload(fileId),
      outputObject: objectKeys.output(jobId, itemId, 'webp'),
      options: { format: 'webp', fit: 'inside', withoutEnlargement: true },
      correlationId: 'req-1',
    };
    expect(Value.Check(ImageProcessTask, task)).toBe(true);
    expect(Value.Check(ImageProcessTask, { ...task, imageBytes: 'AAAA' })).toBe(false);
  });

  it('only lets expiry tasks name keys FileFlow generates', () => {
    const ok = (objectKey: string) => Value.Check(ExpireObjectTask, { v: 1, objectKey });
    expect(ok(objectKeys.upload(fileId))).toBe(true);
    expect(ok(objectKeys.output(jobId, itemId, 'avif'))).toBe(true);
    expect(ok(`uploads/../processed/${jobId}`)).toBe(false);
    expect(ok('uploads/')).toBe(false);
    expect(ok(`other/${fileId}`)).toBe(false);
    expect(ok(objectKeys.output(jobId, itemId, 'exe'))).toBe(false);
  });

  it('builds deterministic task names', () => {
    expect(taskNames.imageProcess(itemId)).toBe(itemId);
    expect(taskNames.imageProcess(itemId, 2)).toBe(`${itemId}-r2`);
    expect(taskNames.watchdog(jobId, 1)).toBe(`watchdog-${jobId}-1`);
  });
});
