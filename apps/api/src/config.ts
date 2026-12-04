import { loadConfig, withBaseConfig } from '@fileflow/platform';
import type { Static } from 'typebox';

export const ApiConfigSchema = withBaseConfig({});
export type ApiConfig = Static<typeof ApiConfigSchema>;

export function loadApiConfig(env?: Record<string, string | undefined>): ApiConfig {
  return loadConfig(ApiConfigSchema, env);
}
