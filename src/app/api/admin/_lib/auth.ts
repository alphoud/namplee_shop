import { getCommerceDb } from '@/adapters/db/drizzle/client'
import { auditLog } from '@/adapters/db/drizzle/schema'
import { getContainer } from '@/config/container'
import type { LegalStatus, SellerLegalSnapshot } from '@/modules/legal'
import { domainError, err, ok, uuidv7, type DomainError, type Result } from '@/modules/shared'

export type AdminRole = 'owner' | 'manager' | 'atelier'

export interface AuthenticatedAdmin {
  readonly id: string
  readonly email: string
  readonly name: string
  readonly role: AdminRole
}

export async function requireAdminSession(
  requestHeaders: Headers,
  allowedRoles: ReadonlyArray<AdminRole> = ['owner', 'manager', 'atelier'],
): Promise<Result<AuthenticatedAdmin, DomainError>> {
  const payload = await getContainer().getPayloadClient()
  const authResult = await payload.auth({ headers: requestHeaders })
  const user = authResult.user as unknown as
    | { id?: string; email?: string; name?: string; role?: AdminRole; active?: boolean }
    | null
    | undefined

  if (!user || !user.id || !user.role || user.active === false) {
    return err(domainError('FORBIDDEN', 'Authentification administrateur requise.'))
  }

  if (!allowedRoles.includes(user.role)) {
    return err(
      domainError(
        'FORBIDDEN',
        `Rôle insuffisant (${user.role}) pour cette action administrateur.`,
      ),
    )
  }

  return ok({
    id: String(user.id),
    email: String(user.email ?? ''),
    name: String(user.name ?? user.email ?? 'Admin'),
    role: user.role,
  })
}

export async function recordAdminAudit(params: {
  readonly admin: AuthenticatedAdmin
  readonly action: string
  readonly entityType: string
  readonly entityId: string
  readonly diff?: Record<string, unknown>
  readonly ipHash?: string | null
}): Promise<void> {
  const db = getCommerceDb()
  await db.insert(auditLog).values({
    id: uuidv7(),
    actorType: 'admin',
    actorId: params.admin.id,
    action: params.action,
    entityType: params.entityType,
    entityId: params.entityId,
    diff: params.diff ?? {},
    ipHash: params.ipHash ?? null,
  })
}

export async function loadSellerLegalSnapshot(): Promise<SellerLegalSnapshot> {
  const payload = await getContainer().getPayloadClient()
  const raw = (await payload.findGlobal({
    slug: 'business_profile',
    overrideAccess: true,
  })) as unknown as Record<string, unknown>

  const phones = Array.isArray(raw.phones)
    ? (raw.phones as Array<{ phone_e164?: string }>)
        .map((p) => p.phone_e164 ?? '')
        .filter(Boolean)
    : []

  return {
    legalStatus: (raw.legal_status as LegalStatus) ?? 'individual_unregistered',
    tradeName: String(raw.trade_name ?? "Namp'lee"),
    legalName: typeof raw.legal_name === 'string' ? raw.legal_name : null,
    responsiblePersonName: String(raw.responsible_person_name ?? 'À confirmer'),
    addressLine: typeof raw.address_line === 'string' ? raw.address_line : null,
    city: String(raw.city ?? 'Dakar'),
    country: String(raw.country ?? 'Sénégal'),
    phones,
    contactEmail: typeof raw.contact_email === 'string' ? raw.contact_email : null,
    rccm: typeof raw.rccm === 'string' ? raw.rccm : null,
    ninea: typeof raw.ninea === 'string' ? raw.ninea : null,
    vatRegistered: Boolean(raw.vat_registered),
    vatRateBps: typeof raw.vat_rate_bps === 'number' ? raw.vat_rate_bps : 0,
    receiptFooter: typeof raw.receipt_footer === 'string' ? raw.receipt_footer : null,
    invoiceFooter: typeof raw.invoice_footer === 'string' ? raw.invoice_footer : null,
    effectiveFrom: typeof raw.effective_from === 'string' ? raw.effective_from : null,
  }
}
