import { and, eq, gt, inArray } from 'drizzle-orm';
import type { Db } from '../connection.js';
import { files, type FileRow, type NewFile } from '../schema.js';

export interface NewOriginalFile {
  id: string;
  ownerId: string;
  objectKey: string;
  originalName: string;
  declaredType: string;
  expiresAt: Date;
}

export async function insertOriginalFiles(
  db: Db,
  input: readonly NewOriginalFile[],
): Promise<void> {
  if (input.length === 0) return;
  const rows: NewFile[] = input.map((f) => ({
    id: f.id,
    owner_id: f.ownerId,
    role: 'original',
    status: 'pending_upload',
    source_file_id: null,
    object_key: f.objectKey,
    original_name: f.originalName,
    declared_type: f.declaredType,
    detected_format: null,
    size_bytes: null,
    width: null,
    height: null,
    uploaded_at: null,
    expires_at: f.expiresAt,
  }));
  await db.insert(files).values(rows);
}

/** Files the owner can see: theirs and not yet expired. */
export async function getOwnedFiles(
  db: Db,
  ownerId: string,
  ids: readonly string[],
  now: Date,
): Promise<FileRow[]> {
  if (ids.length === 0) return [];
  return db
    .select()
    .from(files)
    .where(
      and(eq(files.owner_id, ownerId), inArray(files.id, [...ids]), gt(files.expires_at, now)),
    );
}

/**
 * pending_upload -> uploaded. Repeating it is harmless: an already-uploaded
 * file is returned unchanged. Returns null when the file isn't the owner's,
 * has expired, or was rejected.
 */
export async function markFileUploaded(
  db: Db,
  input: { fileId: string; ownerId: string; sizeBytes: number; detectedFormat: string; now: Date },
): Promise<FileRow | null> {
  const [updated] = await db
    .update(files)
    .set({
      status: 'uploaded',
      size_bytes: input.sizeBytes,
      detected_format: input.detectedFormat,
      uploaded_at: input.now,
    })
    .where(
      and(
        eq(files.id, input.fileId),
        eq(files.owner_id, input.ownerId),
        eq(files.status, 'pending_upload'),
        gt(files.expires_at, input.now),
      ),
    )
    .returning();
  if (updated) return updated;

  const [existing] = await db
    .select()
    .from(files)
    .where(
      and(
        eq(files.id, input.fileId),
        eq(files.owner_id, input.ownerId),
        eq(files.status, 'uploaded'),
        gt(files.expires_at, input.now),
      ),
    );
  return existing ?? null;
}

/** pending_upload -> rejected, e.g. when the bytes aren't a supported image. */
export async function markFileRejected(
  db: Db,
  input: { fileId: string; ownerId: string; sizeBytes: number | null; now: Date },
): Promise<boolean> {
  const rows = await db
    .update(files)
    .set({ status: 'rejected', size_bytes: input.sizeBytes })
    .where(
      and(
        eq(files.id, input.fileId),
        eq(files.owner_id, input.ownerId),
        eq(files.status, 'pending_upload'),
      ),
    )
    .returning({ id: files.id });
  return rows.length > 0;
}
