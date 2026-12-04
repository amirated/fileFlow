import Fastify, {
  type FastifyBaseLogger,
  type FastifyError,
  type FastifyInstance,
  LogController,
} from 'fastify';
import type { Logger } from 'pino';
import { REQUEST_ID_HEADER, requestIdFrom } from './http.js';

export interface HttpServerOptions {
  logger: Logger;
  /** Largest accepted request body. Our APIs only ever take small JSON. */
  bodyLimitBytes?: number;
}

/** Error body shared by every FileFlow HTTP service. */
export interface ErrorBody {
  error: { code: string; message: string; details?: unknown };
  requestId: string;
}

/**
 * Creates a Fastify instance with the behaviour every FileFlow service shares:
 * request IDs echoed in `x-request-id`, one error body shape, no stack traces
 * or internal messages leaked on 5xx, and JSON-only small bodies.
 */
export function createHttpServer(options: HttpServerOptions): FastifyInstance {
  // pino's Logger satisfies Fastify's logger interface; widening it keeps the
  // instance type equal to plain FastifyInstance everywhere else.
  const logger: FastifyBaseLogger = options.logger;
  const app = Fastify({
    loggerInstance: logger,
    genReqId: requestIdFrom,
    bodyLimit: options.bodyLimitBytes ?? 64 * 1024,
    logController: new LogController({ requestIdLogLabel: 'requestId' }),
    return503OnClosing: true,
  });

  app.addHook('onSend', async (request, reply) => {
    reply.header(REQUEST_ID_HEADER, request.id);
  });

  app.setNotFoundHandler((request, reply) => {
    const body: ErrorBody = {
      error: { code: 'not_found', message: 'Route not found' },
      requestId: request.id,
    };
    return reply.status(404).send(body);
  });

  app.setErrorHandler((error: FastifyError, request, reply) => {
    const status = error.statusCode && error.statusCode >= 400 ? error.statusCode : 500;
    if (status >= 500) {
      request.log.error({ err: error }, 'request failed');
    } else {
      request.log.info({ err: { message: error.message, code: error.code } }, 'request rejected');
    }

    const body: ErrorBody =
      status >= 500
        ? {
            error: { code: 'internal_error', message: 'Internal server error' },
            requestId: request.id,
          }
        : {
            error: {
              code: error.validation ? 'invalid_request' : error.code.toLowerCase(),
              message: error.message,
            },
            requestId: request.id,
          };
    return reply.status(status).send(body);
  });

  return app;
}

/**
 * Starts listening and closes the server cleanly on SIGTERM/SIGINT, which is
 * how Cloud Run stops an instance (it allows about 10 s before a hard kill).
 */
export async function runServer(
  app: FastifyInstance,
  listen: { host: string; port: number },
  shutdownTimeoutMs = 8_000,
): Promise<void> {
  let closing = false;
  const shutdown = (signal: string) => {
    if (closing) return;
    closing = true;
    app.log.info({ signal }, 'shutting down');
    const timer = setTimeout(() => {
      app.log.error('shutdown timed out, exiting');
      process.exit(1);
    }, shutdownTimeoutMs);
    timer.unref();
    app.close().then(
      () => process.exit(0),
      (err: unknown) => {
        app.log.error({ err }, 'error during shutdown');
        process.exit(1);
      },
    );
  };
  process.once('SIGTERM', () => {
    shutdown('SIGTERM');
  });
  process.once('SIGINT', () => {
    shutdown('SIGINT');
  });

  await app.listen(listen);
}
