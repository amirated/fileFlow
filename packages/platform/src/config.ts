import Type, { type Static, type TObject, type TProperties } from 'typebox';
import Value from 'typebox/value';

/** Settings every FileFlow service reads from its environment. */
export const BaseConfigSchema = Type.Object({
  NODE_ENV: Type.Union(
    [Type.Literal('development'), Type.Literal('test'), Type.Literal('production')],
    { default: 'development' },
  ),
  PORT: Type.Integer({ minimum: 1, maximum: 65535, default: 8080 }),
  HOST: Type.String({ default: '0.0.0.0' }),
  LOG_LEVEL: Type.Union(
    [
      Type.Literal('fatal'),
      Type.Literal('error'),
      Type.Literal('warn'),
      Type.Literal('info'),
      Type.Literal('debug'),
      Type.Literal('trace'),
      Type.Literal('silent'),
    ],
    { default: 'info' },
  ),
  /** Cloud Run sets K_REVISION; locally it falls back to "local". */
  K_REVISION: Type.String({ default: 'local' }),
});

export type BaseConfig = Static<typeof BaseConfigSchema>;

export class ConfigError extends Error {
  readonly issues: readonly string[];

  constructor(issues: readonly string[]) {
    super(`Invalid configuration:\n  - ${issues.join('\n  - ')}`);
    this.name = 'ConfigError';
    this.issues = issues;
  }
}

/** Builds a schema made of the base settings plus a service's own settings. */
export function withBaseConfig<P extends TProperties>(properties: P) {
  return Type.Object({ ...BaseConfigSchema.properties, ...properties });
}

/**
 * Reads and validates configuration from an environment object.
 * Applies defaults, converts numeric strings, ignores unrelated variables,
 * and fails fast with every problem listed at once.
 */
export function loadConfig<S extends TObject>(
  schema: S,
  env: Record<string, string | undefined> = process.env,
): Static<S> {
  const relevant: Record<string, unknown> = {};
  for (const key of Object.keys(schema.properties)) {
    const raw = env[key];
    if (raw !== undefined && raw !== '') relevant[key] = raw;
  }

  const withDefaults = Value.Default(schema, relevant);
  const converted = Value.Convert(schema, withDefaults);
  if (Value.Check(schema, converted)) return converted;

  const issues = Value.Errors(schema, converted).map((error) => {
    const path = error.instancePath.replace(/^\//, '') || '(root)';
    return `${path}: ${error.message}`;
  });
  throw new ConfigError(issues);
}
