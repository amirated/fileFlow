import { afterEach, describe, expect, it } from 'vitest';
import { createLogger } from '@fileflow/platform';
import type { FastifyInstance } from 'fastify';
import { buildApp } from '../src/app.js';
import { loadWorkerConfig } from '../src/config.js';

const logger = createLogger({ service: 'test', level: 'silent', version: 't' });

let app: FastifyInstance | undefined;
afterEach(async () => {
  await app?.close();
});

describe('fileflow-image-worker health', () => {
  it('answers /healthz with service and revision', async () => {
    const config = loadWorkerConfig({ K_REVISION: 'fileflow-image-worker-00001-abc' });
    app = buildApp({ config, logger });
    const res = await app.inject({ url: '/healthz' });
    expect(res.statusCode).toBe(200);
    expect(res.json()).toEqual({
      status: 'ok',
      service: 'fileflow-image-worker',
      revision: 'fileflow-image-worker-00001-abc',
    });
    expect(res.headers['x-request-id']).toBeTruthy();
  });
});
