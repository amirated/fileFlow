import { createHttpServer, type Logger } from '@fileflow/platform';
import type { FastifyInstance } from 'fastify';
import type { WorkerConfig } from './config.js';
import { registerHealthRoutes } from './routes/health.js';

export const SERVICE_NAME = 'fileflow-image-worker';

/** Everything the worker needs from the outside world, injected so tests can swap it. */
export interface WorkerDeps {
  config: WorkerConfig;
  logger: Logger;
}

export function buildApp(deps: WorkerDeps): FastifyInstance {
  const app = createHttpServer({ logger: deps.logger });
  registerHealthRoutes(app, { service: SERVICE_NAME, revision: deps.config.K_REVISION });
  return app;
}
