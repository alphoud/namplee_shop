import type { DomainError, Result } from '@/modules/shared'
import type { CustomerSession } from '../domain/account-types'

export interface AuthMutationOutcome {
  readonly session: CustomerSession
  readonly setCookieHeaders: ReadonlyArray<string>
}

export interface AuthSignOutOutcome {
  readonly setCookieHeaders: ReadonlyArray<string>
}

export interface CustomerAuthPort {
  registerWithPhone(input: {
    readonly name: string
    readonly phoneE164: string
    readonly email: string | null
    readonly password: string
    readonly requestHeaders?: Headers
  }): Promise<Result<AuthMutationOutcome, DomainError>>

  loginWithPhone(input: {
    readonly phoneE164: string
    readonly password: string
    readonly requestHeaders?: Headers
  }): Promise<Result<AuthMutationOutcome, DomainError>>

  logout(requestHeaders: Headers): Promise<Result<AuthSignOutOutcome, DomainError>>

  getSession(requestHeaders: Headers): Promise<CustomerSession | null>

  verifyPassword(input: {
    readonly phoneE164: string
    readonly password: string
  }): Promise<boolean>

  deleteAuthUser(userId: string): Promise<void>
}
