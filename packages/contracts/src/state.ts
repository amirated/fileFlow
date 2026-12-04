import type { ItemStatus, JobStatus } from './enums.js';

/**
 * Legal item transitions. `processing -> processing` is a reclaim after a
 * lease expired; it bumps the attempt number (the fencing token).
 */
const ITEM_TRANSITIONS: Record<ItemStatus, readonly ItemStatus[]> = {
  queued: ['processing', 'failed'],
  processing: ['processing', 'succeeded', 'failed'],
  succeeded: [],
  failed: [],
};

export function canTransitionItem(from: ItemStatus, to: ItemStatus): boolean {
  return ITEM_TRANSITIONS[from].includes(to);
}

export function isTerminalItem(status: ItemStatus): boolean {
  return ITEM_TRANSITIONS[status].length === 0;
}

const TERMINAL_JOB: readonly JobStatus[] = ['completed', 'completed_with_errors', 'failed'];

export function isTerminalJob(status: JobStatus): boolean {
  return TERMINAL_JOB.includes(status);
}

export interface JobCounts {
  total: number;
  succeeded: number;
  failed: number;
  /** True once any item has been claimed by a worker. */
  started: boolean;
}

/** The job status implied by its item counts. */
export function deriveJobStatus(counts: JobCounts): JobStatus {
  const { total, succeeded, failed, started } = counts;
  if (total < 1 || succeeded < 0 || failed < 0 || succeeded + failed > total) {
    throw new RangeError(`Inconsistent job counts: ${JSON.stringify(counts)}`);
  }
  if (succeeded + failed === total) {
    if (failed === 0) return 'completed';
    if (succeeded === 0) return 'failed';
    return 'completed_with_errors';
  }
  return started || succeeded + failed > 0 ? 'processing' : 'queued';
}
