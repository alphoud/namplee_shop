import { domainError, err, ok, type DomainError, type Result } from '@/modules/shared'

export const MIN_CUSTOMER_PASSWORD_LENGTH = 10
export const MAX_CUSTOMER_PASSWORD_LENGTH = 128

/**
 * Liste déterministe de mots de passe notoirement faibles ou compromis.
 * Complète le plugin Better Auth HaveIBeenPwned (actif hors environnement local).
 */
const COMPROMISED_PASSWORDS = new Set([
  '1234567890',
  '12345678901',
  '123456789012',
  '0000000000',
  '1111111111',
  'password123',
  'password1234',
  'motdepasse',
  'motdepasse1',
  'motdepasse123',
  'azerty1234',
  'azertyuiop',
  'qwerty1234',
  'qwertyuiop',
  'namplee123',
  'namplee1234',
  'nampleedakar',
  'dakar12345',
  'senegal123',
  'senegal1234',
  'senegal2026',
  'iloveyou123',
  'welcome123',
  'admin12345',
  'passw0rd123',
  'letmein123',
])

export function validateCustomerPassword(password: string): Result<string, DomainError> {
  if (typeof password !== 'string') {
    return err(
      domainError('VALIDATION_ERROR', 'Le mot de passe est obligatoire.', { field: 'password' }),
    )
  }

  if (password.length < MIN_CUSTOMER_PASSWORD_LENGTH) {
    return err(
      domainError(
        'VALIDATION_ERROR',
        `Le mot de passe doit contenir au moins ${MIN_CUSTOMER_PASSWORD_LENGTH} caractères.`,
        { field: 'password' },
      ),
    )
  }

  if (password.length > MAX_CUSTOMER_PASSWORD_LENGTH) {
    return err(
      domainError(
        'VALIDATION_ERROR',
        `Le mot de passe ne doit pas dépasser ${MAX_CUSTOMER_PASSWORD_LENGTH} caractères.`,
        { field: 'password' },
      ),
    )
  }

  const normalized = password.trim().toLowerCase()
  if (COMPROMISED_PASSWORDS.has(normalized) || /^([a-z0-9])\1+$/i.test(normalized)) {
    return err(
      domainError(
        'VALIDATION_ERROR',
        'Ce mot de passe est trop courant ou compromis. Choisissez une phrase plus personnelle.',
        { field: 'password' },
      ),
    )
  }

  return ok(password)
}
