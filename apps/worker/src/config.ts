import { loadConfig, withBaseConfig } from '@fileflow/platform';
import type { Static } from 'typebox';

export const WorkerConfigSchema = withBaseConfig({});
export type WorkerConfig = Static<typeof WorkerConfigSchema>;

export function loadWorkerConfig(env?: Record<string, string | undefined>): WorkerConfig {
  return loadConfig(WorkerConfigSchema, env);
}
