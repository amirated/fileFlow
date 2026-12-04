import type { FastifyInstance } from 'fastify';
import Type from 'typebox';

const HealthResponse = Type.Object({
  status: Type.Literal('ok'),
  service: Type.String(),
  revision: Type.String(),
});

export function registerHealthRoutes(
  app: FastifyInstance,
  info: { service: string; revision: string },
) {
  app.get('/healthz', { schema: { response: { 200: HealthResponse } }, logLevel: 'warn' }, () => ({
    status: 'ok' as const,
    service: info.service,
    revision: info.revision,
  }));
}
