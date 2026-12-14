import pino from 'pino'

/**
 * Logger structuré JSON (§16.5) avec rédaction automatique des champs sensibles / PII.
 */
export const logger = pino({
  level: process.env.LOG_LEVEL ?? (process.env.NODE_ENV === 'test' ? 'silent' : 'info'),
  base: {
    service: 'namplee-boutique',
    env: process.env.APP_ENV ?? 'local',
  },
  redact: {
    paths: [
      'req.headers.authorization',
      'req.headers.cookie',
      '*.authorization',
      '*.cookie',
      '*.password',
      '*.token',
      '*.secret',
      '*.buyerPhone',
      '*.buyerPhoneE164',
      '*.buyerEmail',
      '*.recipientPhone',
      '*.recipientPhoneE164',
      '*.phone',
      '*.email',
    ],
    censor: '[REDACTED]',
  },
})

export function createRequestLogger(scope: string, requestId?: string) {
  return logger.child({
    scope,
    ...(requestId ? { request_id: requestId } : {}),
  })
}
