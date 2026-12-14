export interface TransactionContext {
  readonly __brand: 'TransactionContext'
}

export interface UnitOfWorkOptions {
  readonly lockTimeoutMs?: number
  readonly statementTimeoutMs?: number
}

export interface UnitOfWork {
  run<T>(fn: (tx: TransactionContext) => Promise<T>, opts?: UnitOfWorkOptions): Promise<T>
}

export interface RateLimitDecision {
  readonly allowed: boolean
  readonly remaining: number
  readonly retryAfterSec: number
}

export interface RateLimiter {
  consume(key: string, limit: number, windowSec: number): Promise<RateLimitDecision>
}

export interface BotVerifier {
  verify(token: string, ip: string): Promise<boolean>
}

export interface CdnPurger {
  purgeUrls(urls: string[]): Promise<void>
}

export interface ImageTransform {
  readonly width?: number
  readonly height?: number
  readonly format?: 'avif' | 'webp' | 'jpeg'
  readonly quality?: number
}

export interface MediaStorage {
  put(key: string, body: Uint8Array, contentType: string): Promise<void>
  publicUrl(key: string, transform?: ImageTransform): string
  delete(key: string): Promise<void>
}
