import { describe, expect, it } from 'vitest'
import { EnvValidationError, parseEnv } from '@/config/env'

function validLocalEnv(): Record<string, string> {
  return {
    APP_ENV: 'local',
    APP_ROLE: 'web',
    APP_BASE_URL: 'http://127.0.0.1:3000',
    DATABASE_URL: 'postgresql://namplee:secret@127.0.0.1:5433/namplee',
    DATABASE_URL_DIRECT: 'postgresql://namplee:secret@127.0.0.1:5433/namplee',
    PAYLOAD_SECRET: 'a-very-long-local-payload-secret-32chars',
    BETTER_AUTH_SECRET: 'a-very-long-local-auth-secret-32chars!!',
    S3_ENDPOINT: 'http://127.0.0.1:9000',
    S3_REGION: 'us-east-1',
    S3_BUCKET: 'namplee-media',
    S3_ACCESS_KEY_ID: 'minio_key',
    S3_SECRET_ACCESS_KEY: 'minio_secret',
    MEDIA_PUBLIC_BASE_URL: 'http://127.0.0.1:9000/namplee-media',
    EMAIL_PROVIDER: 'smtp',
    SMTP_URL: 'smtp://127.0.0.1:1025',
    EMAIL_FROM: "Namp'lee <bonjour@namplee.local>",
    WHATSAPP_PROVIDER: 'click_to_chat',
    RATE_LIMITER: 'postgres',
    JOB_RUNNER: 'http_tick',
    JOBS_TICK_SECRET: 'jobs-tick-secret-at-least-24-chars',
    CDN_PURGER: 'none',
    LLM_PROVIDER: 'gemini',
    PAYMENT_PROVIDERS: 'manual',
    DELIVERY_PROVIDERS: 'manual',
    WOLOF_ENABLED: 'false',
    IP_HASH_SALT: 'ip-hash-salt-16ch',
  }
}

describe('parseEnv (CA 1.1 & Annexe A)', () => {
  it('valide une configuration locale complète avec Gemini 3.1 Flash-Lite par défaut', () => {
    const parsed = parseEnv(validLocalEnv())
    expect(parsed.LLM_MODEL).toBe('gemini-3.1-flash-lite')
    expect(parsed.WOLOF_ENABLED).toBe(false)
    expect(parsed.PAYMENT_PROVIDERS).toEqual(['manual'])
    expect(parsed.DELIVERY_PROVIDERS).toEqual(['manual'])
  })

  it('échoue avec un message clair listant la variable manquante', () => {
    const broken = validLocalEnv()
    delete broken.DATABASE_URL
    delete broken.PAYLOAD_SECRET

    expect(() => parseEnv(broken)).toThrow(EnvValidationError)
    try {
      parseEnv(broken)
    } catch (error) {
      expect(error).toBeInstanceOf(EnvValidationError)
      const err = error as EnvValidationError
      expect(err.message).toContain('DATABASE_URL')
      expect(err.message).toContain('PAYLOAD_SECRET')
    }
  })

  it('impose les variables conditionnelles (resend, cloudflare, production)', () => {
    const prod = { ...validLocalEnv(), APP_ENV: 'production', EMAIL_PROVIDER: 'resend' }
    expect(() => parseEnv(prod)).toThrow(EnvValidationError)
    try {
      parseEnv(prod)
    } catch (error) {
      const err = error as EnvValidationError
      const paths = err.issues.map((i) => i.path)
      expect(paths).toContain('RESEND_API_KEY')
      expect(paths).toContain('TURNSTILE_SITE_KEY')
      expect(paths).toContain('BACKUP_AGE_PUBLIC_KEY')
    }
  })
})
