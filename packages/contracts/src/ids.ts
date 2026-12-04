import Type from 'typebox';
import { ulid } from 'ulid';

/**
 * IDs are a short prefix plus a ULID: unique, sortable by creation time,
 * safe in URLs and object keys, and recognisable in logs.
 */
export const ID_PREFIXES = {
  file: 'file',
  job: 'job',
  item: 'item',
} as const;

export type IdKind = keyof typeof ID_PREFIXES;

const ULID = '[0-9A-HJKMNP-TV-Z]{26}';

export function newId(kind: IdKind, now: number = Date.now()): string {
  return `${ID_PREFIXES[kind]}_${ulid(now)}`;
}

export function isId(kind: IdKind, value: string): boolean {
  return new RegExp(`^${ID_PREFIXES[kind]}_${ULID}$`).test(value);
}

export const FileId = Type.String({ pattern: `^file_${ULID}$` });
export const JobId = Type.String({ pattern: `^job_${ULID}$` });
export const ItemId = Type.String({ pattern: `^item_${ULID}$` });
