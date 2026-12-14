import { betterAuth } from 'better-auth'
import { drizzleAdapter } from 'better-auth/adapters/drizzle'
import { haveIBeenPwned, isPasswordCompromised } from 'better-auth/plugins/haveibeenpwned'
import { phoneNumber } from 'better-auth/plugins/phone-number'
import { and, eq } from 'drizzle-orm'
import type { AppEnvConfig } from '@/config/env'
import {
  buildSyntheticEmail,
  MAX_CUSTOMER_PASSWORD_LENGTH,
  MIN_CUSTOMER_PASSWORD_LENGTH,
  toPublicEmail,
  type AuthMutationOutcome,
  type AuthSignOutOutcome,
  type CustomerAuthPort,
  type CustomerSession,
} from '@/modules/accounts'
import { domainError, err, ok, uuidv7, type DomainError, type Result } from '@/modules/shared'
import type { CommerceDb } from '@/adapters/db/drizzle/client'
import { authAccounts, authSessions, authUsers, authVerifications } from '@/adapters/db/drizzle/schema'

function extractSetCookies(response: Response): string[] {
  const headersObj = response.headers as Headers & { getSetCookie?: () => string[] }
  if (typeof headersObj.getSetCookie === 'function') {
    return headersObj.getSetCookie()
  }
  const single = response.headers.get('set-cookie')
  return single ? [single] : []
}

function buildCookieHeaderFromSetCookies(setCookies: ReadonlyArray<string>): Headers {
  const pairs = setCookies
    .map((raw) => raw.split(';')[0]?.trim())
    .filter((pair): pair is string => Boolean(pair))
  const headers = new Headers()
  if (pairs.length > 0) {
    headers.set('cookie', pairs.join('; '))
  }
  return headers
}

export function createCustomerBetterAuth(db: CommerceDb, env: AppEnvConfig) {
  return betterAuth({
    secret: env.BETTER_AUTH_SECRET,
    baseURL: env.APP_BASE_URL,
    basePath: '/api/customer-auth',
    database: drizzleAdapter(db, {
      provider: 'pg',
      schema: {
        user: authUsers,
        session: authSessions,
        account: authAccounts,
        verification: authVerifications,
      },
    }),
    emailAndPassword: {
      enabled: true,
      autoSignIn: true,
      minPasswordLength: MIN_CUSTOMER_PASSWORD_LENGTH,
      maxPasswordLength: MAX_CUSTOMER_PASSWORD_LENGTH,
    },
    session: {
      expiresIn: 60 * 60 * 24 * 30, // 30 jours
      updateAge: 60 * 60 * 24, // renouvellement quotidien
      cookieCache: {
        enabled: false,
      },
    },
    advanced: {
      cookiePrefix: 'namplee_customer',
      useSecureCookies: env.APP_ENV !== 'local',
    },
    plugins: [
      phoneNumber({
        requireVerification: false,
        sendOTP: async () => {
          // OTP SMS/WhatsApp réservé à la Phase 4
        },
        phoneNumberValidator: (value) => /^\+[1-9]\d{6,14}$/.test(value),
      }),
      haveIBeenPwned({
        enabled: env.APP_ENV !== 'local',
        customPasswordCompromisedMessage:
          'Ce mot de passe a été détecté dans une fuite de données. Choisissez-en un autre.',
      }),
    ],
  })
}

export type CustomerBetterAuthInstance = ReturnType<typeof createCustomerBetterAuth>

export class BetterAuthCustomerAdapter implements CustomerAuthPort {
  public readonly auth: CustomerBetterAuthInstance
  private readonly appEnv: AppEnvConfig['APP_ENV']

  constructor(
    private readonly db: CommerceDb,
    env: AppEnvConfig,
  ) {
    this.appEnv = env.APP_ENV
    this.auth = createCustomerBetterAuth(db, env)
  }

  public async registerWithPhone(input: {
    readonly name: string
    readonly phoneE164: string
    readonly email: string | null
    readonly password: string
    readonly requestHeaders?: Headers
  }): Promise<Result<AuthMutationOutcome, DomainError>> {
    const existingByPhone = await this.db
      .select({ id: authUsers.id })
      .from(authUsers)
      .where(eq(authUsers.phoneNumber, input.phoneE164))
      .limit(1)
    if (existingByPhone.length > 0) {
      return err(
        domainError(
          'CONFLICT',
          'Un compte existe déjà avec ce numéro de téléphone. Connectez-vous pour y accéder.',
          { field: 'phone' },
        ),
      )
    }

    const effectiveEmail = input.email ?? buildSyntheticEmail(input.phoneE164)
    if (input.email) {
      const existingByEmail = await this.db
        .select({ id: authUsers.id })
        .from(authUsers)
        .where(eq(authUsers.email, effectiveEmail))
        .limit(1)
      if (existingByEmail.length > 0) {
        return err(
          domainError(
            'CONFLICT',
            'Un compte existe déjà avec cette adresse email.',
            { field: 'email' },
          ),
        )
      }
    }

    if (this.appEnv !== 'local') {
      try {
        const compromised = await isPasswordCompromised(input.password)
        if (compromised) {
          return err(
            domainError(
              'VALIDATION_ERROR',
              'Ce mot de passe a été détecté dans une fuite de données. Choisissez-en un autre.',
              { field: 'password' },
            ),
          )
        }
      } catch {
        return err(
          domainError(
            'INTERNAL',
            'Vérification de sécurité du mot de passe indisponible. Réessayez dans un instant.',
          ),
        )
      }
    }

    try {
      const ctx = await this.auth.$context
      const passwordHash = await ctx.password.hash(input.password)
      const userId = uuidv7()
      const accountId = uuidv7()
      const now = new Date()

      await this.db.transaction(async (tx) => {
        await tx.insert(authUsers).values({
          id: userId,
          name: input.name,
          email: effectiveEmail,
          emailVerified: false,
          phoneNumber: input.phoneE164,
          phoneNumberVerified: false,
          createdAt: now,
          updatedAt: now,
        })

        await tx.insert(authAccounts).values({
          id: accountId,
          accountId: userId,
          providerId: 'credential',
          userId,
          password: passwordHash,
          createdAt: now,
          updatedAt: now,
        })
      })

      return this.loginWithPhone({
        phoneE164: input.phoneE164,
        password: input.password,
        requestHeaders: input.requestHeaders,
      })
    } catch {
      return err(domainError('INTERNAL', 'Erreur lors de la création du compte client.'))
    }
  }

  public async loginWithPhone(input: {
    readonly phoneE164: string
    readonly password: string
    readonly requestHeaders?: Headers
  }): Promise<Result<AuthMutationOutcome, DomainError>> {
    try {
      const response = await this.auth.api.signInPhoneNumber({
        body: {
          phoneNumber: input.phoneE164,
          password: input.password,
        },
        headers: input.requestHeaders,
        asResponse: true,
      })

      if (!response.ok) {
        return err(domainError('UNAUTHORIZED', 'Identifiants incorrects.'))
      }

      const setCookieHeaders = extractSetCookies(response)
      const resolved = await this.getSession(buildCookieHeaderFromSetCookies(setCookieHeaders))
      if (!resolved) {
        return err(domainError('UNAUTHORIZED', 'Identifiants incorrects.'))
      }

      return ok({
        session: resolved,
        setCookieHeaders,
      })
    } catch {
      return err(domainError('UNAUTHORIZED', 'Identifiants incorrects.'))
    }
  }

  public async logout(requestHeaders: Headers): Promise<Result<AuthSignOutOutcome, DomainError>> {
    try {
      const response = await this.auth.api.signOut({
        headers: requestHeaders,
        asResponse: true,
      })
      return ok({
        setCookieHeaders: extractSetCookies(response),
      })
    } catch {
      return ok({ setCookieHeaders: [] })
    }
  }

  public async getSession(requestHeaders: Headers): Promise<CustomerSession | null> {
    try {
      const result = await this.auth.api.getSession({
        headers: requestHeaders,
      })
      if (!result?.user || !result?.session) {
        return null
      }
      const user = result.user as typeof result.user & { phoneNumber?: string | null }
      let phoneE164 = user.phoneNumber ?? null
      if (!phoneE164) {
        const [dbUser] = await this.db
          .select({ phoneNumber: authUsers.phoneNumber })
          .from(authUsers)
          .where(eq(authUsers.id, user.id))
          .limit(1)
        phoneE164 = dbUser?.phoneNumber ?? ''
      }

      return {
        userId: user.id,
        name: user.name,
        phoneE164,
        email: toPublicEmail(user.email),
        sessionId: result.session.id,
      }
    } catch {
      return null
    }
  }

  public async verifyPassword(input: {
    readonly phoneE164: string
    readonly password: string
  }): Promise<boolean> {
    try {
      const [user] = await this.db
        .select({ id: authUsers.id })
        .from(authUsers)
        .where(eq(authUsers.phoneNumber, input.phoneE164))
        .limit(1)
      if (!user) return false

      const [account] = await this.db
        .select({ password: authAccounts.password })
        .from(authAccounts)
        .where(and(eq(authAccounts.userId, user.id), eq(authAccounts.providerId, 'credential')))
        .limit(1)
      if (!account?.password) return false

      const ctx = await this.auth.$context
      return ctx.password.verify({
        hash: account.password,
        password: input.password,
      })
    } catch {
      return false
    }
  }

  public async deleteAuthUser(userId: string): Promise<void> {
    await this.db.delete(authUsers).where(eq(authUsers.id, userId))
  }
}
