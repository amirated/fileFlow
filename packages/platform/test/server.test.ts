import { describe, expect, it } from 'vitest';
import { createHttpServer, createLogger } from '../src/index.js';

const silent = createLogger({ service: 'test', level: 'silent', version: 't' });

describe('createHttpServer', () => {
  it('echoes a well-formed incoming request ID', async () => {
    const app = createHttpServer({ logger: silent });
    app.get('/x', () => ({ ok: true }));
    const res = await app.inject({ url: '/x', headers: { 'x-request-id': 'req-12345678' } });
    expect(res.headers['x-request-id']).toBe('req-12345678');
  });

  it('replaces a malformed request ID instead of echoing it', async () => {
    const app = createHttpServer({ logger: silent });
    app.get('/x', () => ({ ok: true }));
    const res = await app.inject({ url: '/x', headers: { 'x-request-id': 'bad id <script>' } });
    expect(res.headers['x-request-id']).toMatch(/^[0-9a-f-]{36}$/);
  });

  it('returns the shared error body for unknown routes', async () => {
    const app = createHttpServer({ logger: silent });
    const res = await app.inject({ url: '/nope' });
    expect(res.statusCode).toBe(404);
    expect(res.json()).toEqual({
      error: { code: 'not_found', message: 'Route not found' },
      requestId: res.headers['x-request-id'],
    });
  });

  it('hides internal error details on 5xx', async () => {
    const app = createHttpServer({ logger: silent });
    app.get('/boom', () => {
      throw new Error('database password is hunter2');
    });
    const res = await app.inject({ url: '/boom' });
    expect(res.statusCode).toBe(500);
    expect(res.body).not.toContain('hunter2');
    expect(res.json()).toMatchObject({
      error: { code: 'internal_error', message: 'Internal server error' },
    });
  });

  it('reports validation failures as invalid_request', async () => {
    const app = createHttpServer({ logger: silent });
    app.post(
      '/v',
      {
        schema: {
          body: {
            type: 'object',
            required: ['n'],
            properties: { n: { type: 'integer' } },
          },
        },
      },
      () => ({ ok: true }),
    );
    const res = await app.inject({ method: 'POST', url: '/v', payload: { n: 'x' } });
    expect(res.statusCode).toBe(400);
    expect(res.json()).toMatchObject({ error: { code: 'invalid_request' } });
  });

  it('rejects bodies over the size limit', async () => {
    const app = createHttpServer({ logger: silent, bodyLimitBytes: 100 });
    app.post('/v', () => ({ ok: true }));
    const res = await app.inject({
      method: 'POST',
      url: '/v',
      payload: { data: 'x'.repeat(500) },
    });
    expect(res.statusCode).toBe(413);
  });
});
