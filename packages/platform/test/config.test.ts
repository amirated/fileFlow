import { describe, expect, it } from 'vitest';
import Type from 'typebox';
import { ConfigError, loadConfig, withBaseConfig } from '../src/index.js';

const Schema = withBaseConfig({
  BUCKET: Type.String({ minLength: 1 }),
  MAX_FILES: Type.Integer({ minimum: 1, default: 20 }),
});

describe('loadConfig', () => {
  it('applies defaults and converts numeric strings', () => {
    const config = loadConfig(Schema, { BUCKET: 'b', PORT: '9090' });
    expect(config).toMatchObject({
      NODE_ENV: 'development',
      PORT: 9090,
      HOST: '0.0.0.0',
      LOG_LEVEL: 'info',
      K_REVISION: 'local',
      BUCKET: 'b',
      MAX_FILES: 20,
    });
  });

  it('ignores unrelated environment variables', () => {
    const config = loadConfig(Schema, { BUCKET: 'b', HOME: '/root', PATH: '/bin' });
    expect(config).not.toHaveProperty('HOME');
    expect(config).not.toHaveProperty('PATH');
  });

  it('treats empty strings as unset so defaults apply', () => {
    expect(loadConfig(Schema, { BUCKET: 'b', PORT: '' }).PORT).toBe(8080);
  });

  it('reports every invalid or missing setting at once', () => {
    let error: unknown;
    try {
      loadConfig(Schema, { PORT: 'not-a-port', LOG_LEVEL: 'loud' });
    } catch (e) {
      error = e;
    }
    expect(error).toBeInstanceOf(ConfigError);
    const message = (error as ConfigError).message;
    expect(message).toContain('PORT');
    expect(message).toContain('LOG_LEVEL');
    expect(message).toContain('BUCKET');
  });

  it('rejects out-of-range numbers', () => {
    expect(() => loadConfig(Schema, { BUCKET: 'b', PORT: '70000' })).toThrow(ConfigError);
  });
});
