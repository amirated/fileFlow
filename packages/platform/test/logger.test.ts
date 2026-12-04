import { Writable } from 'node:stream';
import { describe, expect, it } from 'vitest';
import { createLogger } from '../src/index.js';

function capture() {
  const lines: Record<string, unknown>[] = [];
  const destination = new Writable({
    write(chunk: Buffer, _enc, done) {
      for (const line of chunk.toString().split('\n').filter(Boolean)) {
        lines.push(JSON.parse(line) as Record<string, unknown>);
      }
      done();
    },
  });
  return { lines, destination };
}

describe('createLogger', () => {
  it('writes Cloud Logging fields: severity, message, service', () => {
    const { lines, destination } = capture();
    const log = createLogger({ service: 'svc', level: 'info', version: 'r1', destination });
    log.warn({ jobId: 'job_1' }, 'something odd');

    expect(lines).toHaveLength(1);
    expect(lines[0]).toMatchObject({
      severity: 'WARNING',
      message: 'something odd',
      service: 'svc',
      version: 'r1',
      jobId: 'job_1',
    });
    expect(lines[0]).not.toHaveProperty('level');
    expect(lines[0]).not.toHaveProperty('msg');
  });

  it('maps fatal to CRITICAL and respects the level', () => {
    const { lines, destination } = capture();
    const log = createLogger({ service: 'svc', level: 'error', version: 'r1', destination });
    log.info('dropped');
    log.fatal('boom');
    expect(lines.map((l) => l['severity'])).toEqual(['CRITICAL']);
  });

  it('redacts credentials in request headers', () => {
    const { lines, destination } = capture();
    const log = createLogger({ service: 'svc', level: 'info', version: 'r1', destination });
    log.info({ req: { headers: { authorization: 'Bearer secret', cookie: 'sid=abc' } } }, 'req');
    const headers = (lines[0]?.['req'] as { headers: Record<string, string> }).headers;
    expect(headers.authorization).toBe('[redacted]');
    expect(headers.cookie).toBe('[redacted]');
  });
});
