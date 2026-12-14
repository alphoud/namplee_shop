/**
 * Codes d'erreur métier normatifs de l'API commerce (Annexe B).
 */
export const DOMAIN_ERROR_HTTP_STATUS = {
  VALIDATION_ERROR: 400,
  BOT_CHECK_FAILED: 403,
  RATE_LIMITED: 429,
  CONTACT_BLOCKED: 403,
  TOO_MANY_PENDING_ORDERS: 429,
  ZONE_NOT_SERVED: 422,
  PRODUCT_UNAVAILABLE: 422,
  OUT_OF_STOCK: 409,
  PRICE_CHANGED: 409,
  IDEMPOTENCY_KEY_REUSED: 422,
  CONFLICT_STALE_ORDER: 409,
  INVALID_TRANSITION: 422,
  CONFIRMATION_EXPIRED: 410,
  CONFIRMATION_INVALID: 403,
  UNAUTHORIZED: 401,
  CONFLICT: 409,
  FORBIDDEN: 403,
  NOT_FOUND: 404,
  INTERNAL: 500,
} as const

export type DomainErrorCode = keyof typeof DOMAIN_ERROR_HTTP_STATUS

export interface DomainError {
  readonly code: DomainErrorCode
  readonly message: string
  readonly httpStatus: number
  readonly details?: Record<string, unknown>
}

export function domainError(
  code: DomainErrorCode,
  message: string,
  details?: Record<string, unknown>,
): DomainError {
  return {
    code,
    message,
    httpStatus: DOMAIN_ERROR_HTTP_STATUS[code],
    ...(details ? { details } : {}),
  }
}
