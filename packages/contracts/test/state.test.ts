import { describe, expect, it } from 'vitest';
import {
  ITEM_STATUSES,
  canTransitionItem,
  deriveJobStatus,
  isTerminalItem,
  isTerminalJob,
} from '../src/index.js';

describe('item transitions', () => {
  it.each([
    ['queued', 'processing', true],
    ['queued', 'failed', true],
    ['queued', 'succeeded', false],
    ['processing', 'processing', true],
    ['processing', 'succeeded', true],
    ['processing', 'failed', true],
    ['processing', 'queued', false],
    ['succeeded', 'processing', false],
    ['succeeded', 'failed', false],
    ['failed', 'processing', false],
    ['failed', 'succeeded', false],
  ] as const)('%s -> %s is %s', (from, to, allowed) => {
    expect(canTransitionItem(from, to)).toBe(allowed);
  });

  it('treats only succeeded and failed as terminal', () => {
    expect(ITEM_STATUSES.filter(isTerminalItem)).toEqual(['succeeded', 'failed']);
  });
});

describe('deriveJobStatus', () => {
  it.each([
    [{ total: 3, succeeded: 0, failed: 0, started: false }, 'queued'],
    [{ total: 3, succeeded: 0, failed: 0, started: true }, 'processing'],
    [{ total: 3, succeeded: 1, failed: 0, started: true }, 'processing'],
    [{ total: 3, succeeded: 3, failed: 0, started: true }, 'completed'],
    [{ total: 3, succeeded: 2, failed: 1, started: true }, 'completed_with_errors'],
    [{ total: 3, succeeded: 0, failed: 3, started: true }, 'failed'],
    // The sweeper can fail never-started items, so a job can finish unstarted.
    [{ total: 1, succeeded: 0, failed: 1, started: false }, 'failed'],
  ] as const)('%o -> %s', (counts, expected) => {
    expect(deriveJobStatus(counts)).toBe(expected);
  });

  it('rejects impossible counts', () => {
    expect(() => deriveJobStatus({ total: 2, succeeded: 2, failed: 1, started: true })).toThrow(
      RangeError,
    );
    expect(() => deriveJobStatus({ total: 0, succeeded: 0, failed: 0, started: false })).toThrow(
      RangeError,
    );
  });

  it('marks only finished statuses terminal', () => {
    expect(isTerminalJob('processing')).toBe(false);
    expect(isTerminalJob('completed_with_errors')).toBe(true);
  });
});
