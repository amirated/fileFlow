import { createHttpServer, type Logger } from '@fileflow/platform';
import type { FastifyInstance } from 'fastify';
import type { ApiConfig } from './config.js';
import { registerHealthRoutes } from './routes/health.js';

export const SERVICE_NAME = 'fileflow-api';

/** Everything the API needs from the outside world, injected so tests can swap it. */
export interface ApiDeps {
  config: ApiConfig;
  logger: Logger;
}

export function buildApp(deps: ApiDeps): FastifyInstance {
  const app = createHttpServer({ logger: deps.logger });
  registerHealthRoutes(app, { service: SERVICE_NAME, revision: deps.config.K_REVISION });
  return app;
}
