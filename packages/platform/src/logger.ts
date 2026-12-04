import { pino, type Logger, type LoggerOptions } from 'pino';

/** pino level names mapped to Google Cloud Logging severities. */
const SEVERITY: Record<string, string> = {
  trace: 'DEBUG',
  debug: 'DEBUG',
  info: 'INFO',
  warn: 'WARNING',
  error: 'ERROR',
  fatal: 'CRITICAL',
};

export interface LoggerSettings {
  service: string;
  level: string;
  version: string;
  /** Pretty-printing is not used; output is always one JSON object per line. */
  destination?: pino.DestinationStream;
}

/**
 * Structured JSON logger whose fields Cloud Logging understands natively:
 * `severity` instead of a numeric level and `message` instead of `msg`.
 */
export function createLogger(settings: LoggerSettings): Logger {
  const options: LoggerOptions = {
    level: settings.level,
    messageKey: 'message',
    base: { service: settings.service, version: settings.version },
    timestamp: pino.stdTimeFunctions.isoTime,
    formatters: {
      level(label) {
        return { severity: SEVERITY[label] ?? 'DEFAULT' };
      },
    },
    redact: {
      paths: ['req.headers.authorization', 'req.headers.cookie', 'res.headers["set-cookie"]'],
      censor: '[redacted]',
    },
  };
  return settings.destination ? pino(options, settings.destination) : pino(options);
}

export type { Logger };
