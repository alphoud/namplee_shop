import { z } from 'zod'

export class EnvValidationError extends Error {
  public readonly issues: ReadonlyArray<{ path: string; message: string }>

  constructor(issues: ReadonlyArray<{ path: string; message: string }>) {
    const formatted = issues.map((issue) => `  - ${issue.path}: ${issue.message}`).join('\n')
    super(`[ENV] Configuration d'environnement invalide :\n${formatted}`)
    this.name = 'EnvValidationError'
    this.issues = issues
  }
}

const PAYMENT_PROVIDER_VALUES = [
  'manual',
  'wave',
  'orange_money',
  'paydunya',
  'cinetpay',
] as const
export type PaymentProviderCode = (typeof PAYMENT_PROVIDER_VALUES)[number]

const DELIVERY_PROVIDER_VALUES = ['manual', 'yango'] as const
export type DeliveryProviderCode = (typeof DELIVERY_PROVIDER_VALUES)[number]

const optionalNonEmpty = z
  .string()
  .optional()
  .transform((val) => {
    const trimmed = val?.trim()
    return trimmed && trimmed.length > 0 ? trimmed : undefined
  })

const postgresUrlSchema = z
  .string({ error: 'Requis (URL PostgreSQL)' })
  .trim()
  .refine((val) => val.startsWith('postgres://') || val.startsWith('postgresql://'), {
    message: 'Doit commencer par postgres:// ou postgresql://',
  })

function parseCsvEnum<T extends string>(
  raw: string,
  allowed: readonly T[],
  fieldName: string,
  ctx: z.RefinementCtx,
): T[] {
  const parts = raw
    .split(',')
    .map((p) => p.trim())
    .filter(Boolean)

  if (parts.length === 0) {
    ctx.addIssue({
      code: 'custom',
      path: [fieldName],
      message: 'Au moins un fournisseur doit être configuré',
    })
    return []
  }

  const invalid = parts.filter((p) => !allowed.includes(p as T))
  if (invalid.length > 0) {
    ctx.addIssue({
      code: 'custom',
      path: [fieldName],
      message: `Valeur(s) inconnue(s) : ${invalid.join(', ')}. Autorisées : ${allowed.join(', ')}`,
    })
    return []
  }

  return Array.from(new Set(parts)) as T[]
}

const rawEnvSchema = z
  .object({
    APP_ENV: z.enum(['local', 'staging', 'production']).default('local'),
    APP_ROLE: z.enum(['web', 'worker']).default('web'),
    APP_BASE_URL: z.string().trim().url('Doit être une URL valide'),

    DATABASE_URL: postgresUrlSchema,
    DATABASE_URL_DIRECT: postgresUrlSchema,
    TEST_DATABASE_URL: optionalNonEmpty,

    PAYLOAD_SECRET: z.string().trim().min(32, 'Minimum 32 caractères'),
    BETTER_AUTH_SECRET: z.string().trim().min(32, 'Minimum 32 caractères'),

    S3_ENDPOINT: z.string().trim().url('Doit être une URL valide'),
    S3_REGION: z.string().trim().min(1, 'Requis'),
    S3_BUCKET: z.string().trim().min(1, 'Requis'),
    S3_ACCESS_KEY_ID: z.string().trim().min(1, 'Requis'),
    S3_SECRET_ACCESS_KEY: z.string().trim().min(1, 'Requis'),
    MEDIA_PUBLIC_BASE_URL: z.string().trim().url('Doit être une URL valide'),

    EMAIL_PROVIDER: z.enum(['resend', 'smtp', 'console']).default('console'),
    RESEND_API_KEY: optionalNonEmpty,
    SMTP_URL: optionalNonEmpty,
    EMAIL_FROM: z.string().trim().min(3, 'Requis'),

    WHATSAPP_PROVIDER: z.enum(['click_to_chat', 'cloud_api']).default('click_to_chat'),
    WHATSAPP_CLOUD_TOKEN: optionalNonEmpty,
    WHATSAPP_PHONE_NUMBER_ID: optionalNonEmpty,
    WHATSAPP_APP_SECRET: optionalNonEmpty,
    WHATSAPP_VERIFY_TOKEN: optionalNonEmpty,

    TURNSTILE_SITE_KEY: optionalNonEmpty,
    TURNSTILE_SECRET_KEY: optionalNonEmpty,

    RATE_LIMITER: z.enum(['memory', 'postgres', 'upstash']).default('postgres'),
    UPSTASH_REDIS_REST_URL: optionalNonEmpty,
    UPSTASH_REDIS_REST_TOKEN: optionalNonEmpty,

    JOB_RUNNER: z.enum(['http_tick', 'in_process']).default('http_tick'),
    JOBS_TICK_SECRET: z.string().trim().min(24, 'Minimum 24 caractères'),

    CDN_PURGER: z.enum(['none', 'cloudflare']).default('none'),
    CLOUDFLARE_ZONE_ID: optionalNonEmpty,
    CLOUDFLARE_API_TOKEN: optionalNonEmpty,

    LLM_PROVIDER: z.enum(['gemini']).default('gemini'),
    LLM_MODEL: z.string().trim().min(1).default('gemini-3.1-flash-lite'),
    GEMINI_API_KEY: optionalNonEmpty,

    PAYMENT_PROVIDERS: z.string().trim().default('manual'),
    WAVE_API_KEY: optionalNonEmpty,
    WAVE_WEBHOOK_SECRET: optionalNonEmpty,
    PAYDUNYA_MASTER_KEY: optionalNonEmpty,
    PAYDUNYA_PRIVATE_KEY: optionalNonEmpty,
    PAYDUNYA_TOKEN: optionalNonEmpty,
    CINETPAY_API_KEY: optionalNonEmpty,
    CINETPAY_SITE_ID: optionalNonEmpty,

    DELIVERY_PROVIDERS: z.string().trim().default('manual'),
    YANGO_API_KEY: optionalNonEmpty,

    SENTRY_DSN: optionalNonEmpty,
    WOLOF_ENABLED: z
      .enum(['true', 'false'])
      .default('false')
      .transform((val) => val === 'true'),
    IP_HASH_SALT: z.string().trim().min(16, 'Minimum 16 caractères'),
    BACKUP_AGE_PUBLIC_KEY: optionalNonEmpty,
  })
  .superRefine((data, ctx) => {
    if (data.EMAIL_PROVIDER === 'resend' && !data.RESEND_API_KEY) {
      ctx.addIssue({
        code: 'custom',
        path: ['RESEND_API_KEY'],
        message: 'Requis lorsque EMAIL_PROVIDER=resend',
      })
    }
    if (data.EMAIL_PROVIDER === 'smtp' && !data.SMTP_URL) {
      ctx.addIssue({
        code: 'custom',
        path: ['SMTP_URL'],
        message: 'Requis lorsque EMAIL_PROVIDER=smtp',
      })
    }
    if (data.WHATSAPP_PROVIDER === 'cloud_api') {
      if (!data.WHATSAPP_CLOUD_TOKEN) {
        ctx.addIssue({
          code: 'custom',
          path: ['WHATSAPP_CLOUD_TOKEN'],
          message: 'Requis lorsque WHATSAPP_PROVIDER=cloud_api',
        })
      }
      if (!data.WHATSAPP_PHONE_NUMBER_ID) {
        ctx.addIssue({
          code: 'custom',
          path: ['WHATSAPP_PHONE_NUMBER_ID'],
          message: 'Requis lorsque WHATSAPP_PROVIDER=cloud_api',
        })
      }
      if (!data.WHATSAPP_APP_SECRET) {
        ctx.addIssue({
          code: 'custom',
          path: ['WHATSAPP_APP_SECRET'],
          message: 'Requis lorsque WHATSAPP_PROVIDER=cloud_api',
        })
      }
    }
    if (data.RATE_LIMITER === 'upstash') {
      if (!data.UPSTASH_REDIS_REST_URL) {
        ctx.addIssue({
          code: 'custom',
          path: ['UPSTASH_REDIS_REST_URL'],
          message: 'Requis lorsque RATE_LIMITER=upstash',
        })
      }
      if (!data.UPSTASH_REDIS_REST_TOKEN) {
        ctx.addIssue({
          code: 'custom',
          path: ['UPSTASH_REDIS_REST_TOKEN'],
          message: 'Requis lorsque RATE_LIMITER=upstash',
        })
      }
    }
    if (data.CDN_PURGER === 'cloudflare') {
      if (!data.CLOUDFLARE_ZONE_ID) {
        ctx.addIssue({
          code: 'custom',
          path: ['CLOUDFLARE_ZONE_ID'],
          message: 'Requis lorsque CDN_PURGER=cloudflare',
        })
      }
      if (!data.CLOUDFLARE_API_TOKEN) {
        ctx.addIssue({
          code: 'custom',
          path: ['CLOUDFLARE_API_TOKEN'],
          message: 'Requis lorsque CDN_PURGER=cloudflare',
        })
      }
    }
    if (data.APP_ENV !== 'local') {
      if (!data.TURNSTILE_SITE_KEY) {
        ctx.addIssue({
          code: 'custom',
          path: ['TURNSTILE_SITE_KEY'],
          message: 'Requis hors environnement local',
        })
      }
      if (!data.TURNSTILE_SECRET_KEY) {
        ctx.addIssue({
          code: 'custom',
          path: ['TURNSTILE_SECRET_KEY'],
          message: 'Requis hors environnement local',
        })
      }
    }
    if (data.APP_ENV === 'production' && !data.BACKUP_AGE_PUBLIC_KEY) {
      ctx.addIssue({
        code: 'custom',
        path: ['BACKUP_AGE_PUBLIC_KEY'],
        message: 'Requis en production pour chiffrer les sauvegardes',
      })
    }

    parseCsvEnum(data.PAYMENT_PROVIDERS, PAYMENT_PROVIDER_VALUES, 'PAYMENT_PROVIDERS', ctx)
    parseCsvEnum(data.DELIVERY_PROVIDERS, DELIVERY_PROVIDER_VALUES, 'DELIVERY_PROVIDERS', ctx)
  })

export type AppEnvConfig = Omit<
  z.infer<typeof rawEnvSchema>,
  'PAYMENT_PROVIDERS' | 'DELIVERY_PROVIDERS'
> & {
  PAYMENT_PROVIDERS: PaymentProviderCode[]
  DELIVERY_PROVIDERS: DeliveryProviderCode[]
}

export function parseEnv(raw: Record<string, string | undefined>): AppEnvConfig {
  const parsed = rawEnvSchema.safeParse(raw)
  if (!parsed.success) {
    const issues = parsed.error.issues.map((issue) => ({
      path: issue.path.length > 0 ? issue.path.join('.') : 'root',
      message: issue.message,
    }))
    throw new EnvValidationError(issues)
  }

  const paymentProviders = Array.from(
    new Set(
      parsed.data.PAYMENT_PROVIDERS.split(',')
        .map((p) => p.trim())
        .filter(Boolean),
    ),
  ) as PaymentProviderCode[]

  const deliveryProviders = Array.from(
    new Set(
      parsed.data.DELIVERY_PROVIDERS.split(',')
        .map((p) => p.trim())
        .filter(Boolean),
    ),
  ) as DeliveryProviderCode[]

  return {
    ...parsed.data,
    PAYMENT_PROVIDERS: paymentProviders,
    DELIVERY_PROVIDERS: deliveryProviders,
  }
}

let cachedEnv: AppEnvConfig | null = null

export function getEnv(): AppEnvConfig {
  if (!cachedEnv) {
    cachedEnv = parseEnv(process.env)
  }
  return cachedEnv
}

export function resetEnvCache(): void {
  cachedEnv = null
}
