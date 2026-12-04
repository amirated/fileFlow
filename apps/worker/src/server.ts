import { createLogger, runServer } from '@fileflow/platform';
import { buildApp, SERVICE_NAME } from './app.js';
import { loadWorkerConfig } from './config.js';

const config = loadWorkerConfig();
const logger = createLogger({
  service: SERVICE_NAME,
  level: config.LOG_LEVEL,
  version: config.K_REVISION,
});

await runServer(buildApp({ config, logger }), { host: config.HOST, port: config.PORT });
